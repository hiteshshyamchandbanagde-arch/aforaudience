import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { needsActionHref } from '@/lib/needs-action'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { requirePhoneVerification } from '@/lib/verification'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { venueLostBody } from '@/lib/venue-lost'
import { canReapply } from '@/lib/artist-gig-state'
import { overlapAskPush } from '@/lib/artist-overlap'
import { assertNoArtistOverlap, createOverlapRequests, notifyBookedOverlap, isArtistOverlapError, planOverlapAsk } from '@/lib/artist-overlap.server'
import { lineupAgreedSchedule } from '@/lib/schedule-change.server'

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user || user.role !== 'ARTIST') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const artist = await prisma.artist.findUnique({ where: { userId: user.id } })
    if (!artist) {
      return NextResponse.json({ error: 'Artist profile not found' }, { status: 404 })
    }
    const verifyError = await requirePhoneVerification(user, 'applying - the organiser is building their lineup on it')
    if (verifyError) return verifyError

    const body = await req.json()
    const { eventId, message } = body

    if (!eventId) {
      return NextResponse.json({ error: 'Missing eventId' }, { status: 400 })
    }

    const event = await prisma.event.findUnique({ where: { id: eventId }, include: { organiser: true } })
    if (!event || event.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Event not found or not open for applications' }, { status: 404 })
    }
    // B2 (23 Dec) - no artist applications while the venue is being replaced.
    if (await isEventVenueLost(eventId)) {
      return NextResponse.json(venueLostBody(), { status: 409 })
    }

    // Tour by Organiser (12 Aug) - open local/beginner slots on a Tour
    // stop can have their own applicationDeadline, independent of the
    // event date itself (organiser wants lineup locked in before the
    // show, not right up to showtime).
    if (event.applicationDeadline && event.applicationDeadline.getTime() < Date.now()) {
      return NextResponse.json({ error: 'Applications for this event have closed.' }, { status: 400 })
    }

    const existing = await prisma.application.findFirst({
      where: { eventId, artistId: artist.id },
    })
    // 23 Dec B2-C2 - after withdrawing from an approved slot, Apply again
    // re-opens the same application (one row per artist + event).
    let reapply = false
    if (existing) {
      const rows = await prisma.performance.findMany({
        where: { eventId, artistId: artist.id },
        select: { id: true, cancelledAt: true, cancelledBy: true, directPayStatus: true, createdAt: true },
      })
      reapply = canReapply(existing.status, rows)
      if (!reapply) return NextResponse.json({ error: 'You already applied to this event' }, { status: 409 })
    }

    // §4.5 - respect the Organiser's max performer cap, if they set one.
    // A full lineup no longer hard-rejects the application outright -
    // it queues as WAITLISTED instead (Hitesh's own admin note, 22 Jul).
    // FCFS by createdAt. Promotion on a cancellation isn't wired up yet
    // (no cancellation mechanism exists in the app at all) - this ships
    // the queue itself; an Organiser can still manually approve a
    // waitlisted applicant the normal way if a slot frees up.
    let isWaitlisted = false
    if (event.maxPerformers !== null) {
      // cancelledAt: null - a cancelled slot no longer occupies a spot in
      // the lineup, otherwise a cancellation would permanently inflate
      // this count and every future applicant would be wrongly waitlisted
      // even when a real slot is open (see POST /api/performances/[id]/cancel,
      // which already excludes cancelled rows the same way).
      const filledSlots = await prisma.performance.count({ where: { eventId, cancelledAt: null } })
      if (filledSlots >= event.maxPerformers) {
        isWaitlisted = true
      }
    }

    // Auto-approval mode: with verification now required to even submit,
    // every applicant here is already verified - Auto just means the
    // Organiser doesn't want to manually review, so we skip straight to
    // approved as a FREE/exposure slot immediately. The Organiser can
    // still adjust compensation for them afterward from the event page -
    // there's no per-applicant compensation input at apply time, so Auto
    // can only default to Free, never Paid/Buy-in. Waitlisted applicants
    // never auto-approve, even in Auto mode - there's genuinely no slot.
    // Batch 4 B - another show of this artist at that time: the artist gives
    // the two times (409 ARTIST_OVERLAP_TIMES opens that step), the
    // application stays PENDING even in Auto mode, and the other show's
    // organiser is asked. Read only - nothing is written before this.
    const now = new Date()
    const plan = isWaitlisted ? null : await planOverlapAsk(prisma, artist.id, eventId, body.overlapTimes, now)
    if (plan && 'status' in plan) return NextResponse.json(plan.body, { status: plan.status })
    const overlapAsks = plan?.asks ?? []

    const shouldAutoApprove = event.applicationApprovalMode === 'AUTO' && !isWaitlisted && overlapAsks.length === 0

    const nextStatus = isWaitlisted ? 'WAITLISTED' : shouldAutoApprove ? 'APPROVED' : 'PENDING'
    const application = await prisma.$transaction(async (tx) => {
      const row = reapply && existing
        ? await tx.application.update({
            where: { id: existing.id },
            data: { message: message || '', status: nextStatus, createdAt: now },
          })
        : await tx.application.create({
            data: {
              eventId,
              artistId: artist.id,
              message: message || '',
              status: nextStatus,
            },
          })
      if (overlapAsks.length) await createOverlapRequests(tx, artist.id, eventId, overlapAsks)
      return row
    })
    const artistName = user.displayName || user.name || 'An artist'
    for (const a of overlapAsks) {
      const push = overlapAskPush(artistName, a.perf.event, event, a.leaveAt, a.arriveAt, a.expiresAt, now)
      notifyAfterResponse(
        () => sendPushToUser(a.perf.event.organiser.userId, { ...push, url: '/dashboard/organiser#needs-action' }),
        'overlap-ask'
      )
    }

    if (isWaitlisted) {
      const waitlistPosition = await prisma.application.count({
        where: { eventId, status: 'WAITLISTED', createdAt: { lt: application.createdAt } },
      })
      notifyAfterResponse(
        () =>
          sendPushToUser(user.id, {
            title: 'Added to waitlist',
            body: `"${event.title}"'s lineup is full - you're #${waitlistPosition + 1} on the waitlist.`,
            url: `/dashboard/artist/events`,
          }),
        'application-waitlisted'
      )
    } else if (shouldAutoApprove) {
      // Batch 4 B - lock per artist and gate again: a show booked meanwhile
      // leaves the application PENDING instead of creating the slot.
      const placed = await prisma.$transaction(async (tx) => {
        await assertNoArtistOverlap(tx, artist.id, eventId, now)
        const lineupCount = await tx.performance.count({ where: { eventId, cancelledAt: null } })
        await tx.performance.create({
          // Batch 4 C item 3 - what the artist agreed to (start and city).
          data: { ...(await lineupAgreedSchedule(tx, eventId)), eventId, artistId: artist.id, slot: lineupCount + 1, duration: 10, compensationType: 'FREE' },
        })
        return true
      }).catch(async (err: unknown) => {
        if (!isArtistOverlapError(err)) throw err
        await prisma.application.update({ where: { id: application.id }, data: { status: 'PENDING' } })
        return false
      })
      if (!placed) return NextResponse.json({ ...application, status: 'PENDING' }, { status: 201 })

      // Auto-approved - the Organiser doesn't need to review anything, so
      // the artist is the one who needs to know they're locked into the
      // lineup (mirrors the manual-decision push in applications/[id]).
      notifyAfterResponse(
        () =>
          sendPushToUser(user.id, {
            title: "You're in the lineup!",
            body: `Your application to "${event.title}" was auto-approved.`,
            url: `/dashboard/artist/events`,
          }),
        'application-auto-approve'
      )
      // Batch 4 B2 item 1 - other open applications at the same time: one push, after the response.
      notifyBookedOverlap(prisma, sendPushToUser, notifyAfterResponse, user.id, artist.id, eventId)
    } else if (!isWaitlisted) {
      // Manual review needed - this is the Organiser's actual queue, not
      // just Admin's. Skip entirely on auto-approve or waitlist (above) -
      // nothing for the Organiser to act on in either case right now.
      notifyAfterResponse(
        () =>
          sendPushToUser(event.organiser.userId, {
            title: 'New application to review',
            // GEN-2612-020 - name the artist.
            body: overlapAsks.length
              ? `${user.displayName || user.name || 'An artist'} applied to perform at "${event.title}". They have another show at that time; its organiser is asked.`
              : `${user.displayName || user.name || 'An artist'} applied to perform at "${event.title}".`,
            // B5 - opens the same page as its "Needs your action" item.
            url: needsActionHref({ kind: 'ORG_REVIEW_APPLICATIONS', id: eventId, eventId }),
          }),
        'new-application'
      )
    }

    return NextResponse.json(application, { status: 201 })
  } catch (err) {
    console.error('Error creating application:', err)
    return NextResponse.json({ error: 'Failed to submit application' }, { status: 500 })
  }
}
