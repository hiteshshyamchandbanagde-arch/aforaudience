import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { getPaidBookingsEnabled, launchWaveBlock } from '@/lib/platform-settings'
import { DIRECT_BOOKINGS_WAVE, isPaidPerformance } from '@/lib/launch-waves'
import { performanceDirectPayCreateData } from '@/lib/performance-direct-pay'
import { lineupPush, ARTIST_PAYMENTS_URL } from '@/lib/approval-push'
import { carryApproval, carryApprovedPush } from '@/lib/buyin-carry'
import { findCarryCredit, isCarryClash } from '@/lib/buyin-carry.server'
import { atVenueApprovalData } from '@/lib/artist-payment-mode'
import { APPROVE_OVERLAP_MESSAGE } from '@/lib/artist-overlap'
import { approveOwnOverlapRequests, assertNoArtistOverlap, checkArtistOverlap, closeRequestsForApplication, isArtistOverlapError, notifyBookedOverlap, overlapConflictBody } from '@/lib/artist-overlap.server'
import { lineupAgreedSchedule } from '@/lib/schedule-change.server'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const application = await prisma.application.findUnique({ where: { id }, include: { event: true, artist: true } })
    if (!application) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 })
    }

    if (user.role !== 'ADMIN') {
      const organiser = await prisma.organiser.findUnique({ where: { id: application.event.organiserId } })
      if (!organiser || organiser.userId !== user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      if (!organiser.isApproved) {
        return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
      }
    }

    const { status, compensationType, feeAmount, buyInAmount, paymentMethod, confirmOverlap } = await req.json()
    // S1b-a - direct-bookings gate (W2 since 30 Nov; was W4): approving books a lineup slot on these terms (the
    // explicit override, else the event default - same resolution as
    // below). A PAID / BUY_IN slot is refused while W2 is closed, before
    // anything is written. FREE approvals and REJECTED/PENDING go ahead.
    const w4CompType = ['PAID', 'FREE', 'BUY_IN'].includes(compensationType)
      ? compensationType
      : application.event.defaultCompensationType
    const w4 = status === 'APPROVED' && isPaidPerformance(w4CompType) ? await launchWaveBlock(DIRECT_BOOKINGS_WAVE, user.role) : null
    if (w4) return NextResponse.json(w4.body, { status: w4.status })
    if (!['APPROVED', 'REJECTED', 'PENDING'].includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 })
    }

    if (status === 'APPROVED' && application.event.maxPerformers !== null) {
      // cancelledAt: null - same reasoning as POST /api/applications: a
      // cancelled slot must not count against capacity, or the lineup
      // reads as permanently full after the first cancellation even
      // once the waitlist has already backfilled the real open spot.
      const filledSlots = await prisma.performance.count({ where: { eventId: application.eventId, cancelledAt: null } })
      if (filledSlots >= application.event.maxPerformers) {
        return NextResponse.json({ error: 'This event\'s lineup is already full' }, { status: 409 })
      }
    }

    // Batch 4 B - overlap gate BEFORE anything is written: an artist with
    // another show at that time needs that show's organiser's yes.
    const now = new Date()
    const activePerformance = status === 'APPROVED'
      ? await prisma.performance.findFirst({ where: { eventId: application.eventId, artistId: application.artistId, cancelledAt: null }, select: { id: true } })
      : null
    if (status === 'APPROVED' && !activePerformance) {
      // Same organiser for both shows: their one confirm (confirmOverlap)
      // stores their yes on the requests whose blocking show is theirs.
      if (confirmOverlap === true) {
        await approveOwnOverlapRequests(prisma, application.event.organiserId, application.artistId, application.eventId, user.id, now)
      }
      const gate = await checkArtistOverlap(prisma, application.artistId, application.eventId, now)
      if (!gate.ok) return NextResponse.json(overlapConflictBody(APPROVE_OVERLAP_MESSAGE), { status: 409 })
    }

    // Approving with a new slot writes the status inside the slot's
    // transaction (after the re-check); every other change writes it here.
    // B2 item 4 - a rejection closes the application's open overlap requests
    // in the same write: the other organiser is not asked for nothing.
    let updated: Awaited<ReturnType<typeof prisma.application.update>> | null = status === 'APPROVED' && !activePerformance
      ? null
      : status === 'REJECTED'
        ? (await prisma.$transaction([
            prisma.application.update({ where: { id }, data: { status } }),
            closeRequestsForApplication(prisma, application.artistId, application.eventId, now),
          ]))[0]
        : await prisma.application.update({ where: { id }, data: { status } })

    // Approving an application books the artist a lineup slot for the event.
    let lineupSlot: { compensationType: string; buyInAmount: number | null; directPayStatus: string | null; expiresAt: Date | null } | null = null
    let carryPush: { title: string; body: string; url: string } | null = null
    if (status === 'APPROVED') {
      // 23 Dec B2-C2 - only an ACTIVE row counts: an artist who withdrew and
      // applied again gets a new slot when approved again.
      if (!activePerformance) {
        const lineupCount = await prisma.performance.count({ where: { eventId: application.eventId, cancelledAt: null } })
        // Fall back to the event's own declared default terms (set at
        // creation, shown to the Artist before they applied) rather than
        // silently defaulting to FREE when the Organiser doesn't pass an
        // explicit override here - previously an Organiser who declared
        // "Paid ₹500" but forgot to fill in the per-artist override at
        // approval time would have silently downgraded the artist to FREE.
        const validCompType = ['PAID', 'FREE', 'BUY_IN'].includes(compensationType)
          ? compensationType
          : application.event.defaultCompensationType
        const resolvedFeeAmount = compensationType
          ? (validCompType === 'PAID' && feeAmount ? parseFloat(feeAmount) : null)
          : application.event.defaultFeeAmount
        const resolvedBuyInAmount = compensationType
          ? (validCompType === 'BUY_IN' && buyInAmount ? parseFloat(buyInAmount) : null)
          : application.event.defaultBuyInAmount
        // D3 - a PAID/BUY_IN slot agreed while online payments are off (or
        // the organiser chose DIRECT) waits 48 h on a direct payment.
        // B5 - an "At the venue" Buy-in is confirmed on approval: no
        // direct-pay step and no 48 h expiry; paid at the venue.
        const direct = atVenueApprovalData(application.event.artistPaymentMode, validCompType) ?? performanceDirectPayCreateData(
          { compensationType: validCompType, feeAmount: resolvedFeeAmount, buyInAmount: resolvedBuyInAmount },
          await getPaidBookingsEnabled(),
          paymentMethod
        )
        // B8 - a buy-in already paid online for this show counts, only now
        // (approval) and only with a slot free: capacity re-check, credit
        // lookup and the new row in ONE transaction. The unique index on
        // buyInCarriedFromId makes two approvals at once use the credit once.
        const created = await prisma.$transaction(async (tx) => {
          // Batch 4 B - one lock per artist, then the gate again.
          await assertNoArtistOverlap(tx, application.artistId, application.eventId, now)
          if (application.event.maxPerformers !== null) {
            const filled = await tx.performance.count({ where: { eventId: application.eventId, cancelledAt: null } })
            if (filled >= application.event.maxPerformers) return { full: true as const }
          }
          const appRow = await tx.application.update({ where: { id }, data: { status } })
          const credit = await findCarryCredit(tx, application.artistId, application.eventId)
          const carry = carryApproval({ compensationType: validCompType, buyInAmount: resolvedBuyInAmount, credit })
          const row = await tx.performance.create({
          data: {
            // Batch 4 C item 3 - what the artist agreed to (start and city).
            ...(await lineupAgreedSchedule(tx, application.eventId)),
            ...direct,
            ...(carry.mode !== 'none' ? carry.data : {}),
            eventId: application.eventId,
            artistId: application.artistId,
            slot: lineupCount + 1,
            duration: 10,
            compensationType: validCompType,
            feeAmount: resolvedFeeAmount,
            // §4.5 suggestion #6 - Buy-in charges at approval, which is
            // exactly this moment, not at application time. The actual
            // charge/collection isn't wired up yet (needs a payment
            // integration, EPIC C) - this records the agreed amount so
            // that's ready to plug in without a schema change later.
            buyInAmount: resolvedBuyInAmount,
          },
        })
          return { full: false as const, row, carry, credit, appRow }
        }).catch((err: unknown) => {
          if (isCarryClash(err)) return { clash: true as const }
          if (isArtistOverlapError(err)) return { overlap: true as const }
          throw err
        })
        if ('overlap' in created) {
          return NextResponse.json(overlapConflictBody(APPROVE_OVERLAP_MESSAGE), { status: 409 })
        }
        if ('clash' in created) {
          return NextResponse.json({ error: 'This application just changed - refresh and try again.' }, { status: 409 })
        }
        if (created.full) {
          return NextResponse.json({ error: 'This event\'s lineup is already full' }, { status: 409 })
        }
        updated = created.appRow
        lineupSlot = created.row
        if (created.carry.mode !== 'none' && created.credit) {
          const due = created.carry.mode === 'difference' ? created.carry.duePaise : 0
          carryPush = { ...carryApprovedPush(application.event.title, created.credit.creditPaise, created.credit.paidAt, due), url: due > 0 ? ARTIST_PAYMENTS_URL : '/dashboard/artist/events' }
        }
      }
    }

    // Only APPROVED/REJECTED are real decisions worth notifying about -
    // PENDING is an internal reset (e.g. undoing a rejection), not
    // something the artist needs a push for.
    if (status === 'APPROVED' || status === 'REJECTED') {
      // 23 Dec B2-C1 - a buy-in due: "Pay ₹X by <date, time>" to the payment card.
      const push = status === 'APPROVED'
        ? carryPush ?? lineupPush(application.event.title, lineupSlot, `You've been approved to perform at "${application.event.title}".`)
        : { title: 'Application update', body: `Your application to "${application.event.title}" wasn't approved this time.`, url: '/dashboard/artist/events' }
      notifyAfterResponse(() => sendPushToUser(application.artist.userId, push), 'application-decision')
    }
    // Batch 4 B2 item 1 - a new booking: other open applications at the same time get one push.
    if (lineupSlot) notifyBookedOverlap(prisma, sendPushToUser, notifyAfterResponse, application.artist.userId, application.artistId, application.eventId)

    return NextResponse.json(updated)
  } catch (err) {
    console.error('Error updating application:', err)
    return NextResponse.json({ error: 'Failed to update application' }, { status: 500 })
  }
}
