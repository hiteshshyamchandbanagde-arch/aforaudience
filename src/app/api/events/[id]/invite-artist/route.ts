import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { getPaidBookingsEnabled, launchWaveBlock } from '@/lib/platform-settings'
import { DIRECT_BOOKINGS_WAVE, isPaidPerformance } from '@/lib/launch-waves'
import { performanceDirectPayCreateData } from '@/lib/performance-direct-pay'
import { INVITE_OVERLAP_MESSAGE } from '@/lib/artist-overlap'
import { assertNoArtistOverlap, checkArtistOverlap, notifyBookedOverlap, isArtistOverlapError, overlapConflictBody } from '@/lib/artist-overlap.server'
import { lineupAgreedSchedule } from '@/lib/schedule-change.server'

// "Book for your event" card (11 Aug, Hitesh: "keep it invite for
// published event") - the card previously promised an invite action
// that didn't exist anywhere in the app (organisers could only review
// applications artists submitted themselves, never the reverse). This
// is the real thing: an organiser picks one of their own PUBLISHED
// events from the artist's profile and places them directly into the
// lineup - same end state as approving an application (Application
// APPROVED + a Performance row), just skipping the artist having to
// apply first since the organiser is the one reaching out. Reuses the
// exact same defaulting logic as PATCH /api/applications/[id] so an
// invited slot and an approved-application slot are indistinguishable
// afterward (same compensation terms, same cancel affordance already
// in the artist dashboard if they can't make it).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: eventId } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user || user.role !== 'ORGANISER') {
      return NextResponse.json({ error: 'Only organisers can invite artists' }, { status: 403 })
    }

    const organiser = await prisma.organiser.findUnique({ where: { userId: user.id } })
    if (!organiser) {
      return NextResponse.json({ error: 'Organiser profile not found' }, { status: 404 })
    }
    if (!organiser.isApproved) {
      return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
    }

    const { artistId } = await req.json()
    if (!artistId) {
      return NextResponse.json({ error: 'Missing artistId' }, { status: 400 })
    }

    const event = await prisma.event.findUnique({ where: { id: eventId } })
    if (!event || event.organiserId !== organiser.id) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }
    // S1b-a - direct-bookings gate (W2 since 30 Nov; was W4): the invite creates a performance on the event's
    // default terms; a PAID / BUY_IN one is refused while W2 is closed.
    // FREE invites go ahead.
    const w4 = isPaidPerformance(event.defaultCompensationType) ? await launchWaveBlock(DIRECT_BOOKINGS_WAVE, user.role) : null
    if (w4) return NextResponse.json(w4.body, { status: w4.status })
    if (event.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Only published events can invite artists' }, { status: 400 })
    }

    const artist = await prisma.artist.findUnique({ where: { id: artistId } })
    if (!artist) {
      return NextResponse.json({ error: 'Artist not found' }, { status: 404 })
    }

    // Same duplicate guard as POST /api/applications - an artist already
    // applied (in any status) or already performing shouldn't get a
    // second, conflicting row from an invite too.
    const existingApplication = await prisma.application.findFirst({ where: { eventId, artistId } })
    if (existingApplication) {
      return NextResponse.json({ error: 'This artist has already applied to this event' }, { status: 409 })
    }
    const existingPerformance = await prisma.performance.findFirst({ where: { eventId, artistId } })
    if (existingPerformance) {
      return NextResponse.json({ error: 'This artist is already in the lineup' }, { status: 409 })
    }

    if (event.maxPerformers !== null) {
      const filledSlots = await prisma.performance.count({ where: { eventId, cancelledAt: null } })
      if (filledSlots >= event.maxPerformers) {
        return NextResponse.json({ error: "This event's lineup is already full" }, { status: 409 })
      }
    }

    // Batch 4 B - an artist with another show at that time can't be placed
    // directly: they apply and say when they are free. Before any write.
    const now = new Date()
    const gate = await checkArtistOverlap(prisma, artistId, eventId, now)
    if (!gate.ok) return NextResponse.json(overlapConflictBody(INVITE_OVERLAP_MESSAGE), { status: 409 })

    const lineupCount = await prisma.performance.count({ where: { eventId, cancelledAt: null } })

    const paidEnabled = await getPaidBookingsEnabled()
    const txResult = await prisma.$transaction(async (tx) => {
      // Batch 4 B - one lock per artist, then the gate again.
      await assertNoArtistOverlap(tx, artistId, eventId, now)
      const application = await tx.application.create({
        data: {
          eventId,
          artistId,
          status: 'APPROVED',
          message: `Invited directly by ${organiser.orgName} from the artist's profile.`,
        },
      })
      const performance = await tx.performance.create({
        data: {
          // Batch 4 C item 3 - what the artist agreed to (start and city).
          ...(await lineupAgreedSchedule(tx, eventId)),
          eventId,
          artistId,
          slot: lineupCount + 1,
          duration: 10,
          // Same as an organiser-approved application with no per-artist
          // override - falls back to the event's own declared default
          // terms, shown publicly before this invite (§4.5 reasoning,
          // mirrored from applications/[id]/route.ts).
          compensationType: event.defaultCompensationType,
          feeAmount: event.defaultCompensationType === 'PAID' ? event.defaultFeeAmount : null,
          buyInAmount: event.defaultCompensationType === 'BUY_IN' ? event.defaultBuyInAmount : null,
          // D3 - PAID/BUY_IN with online payments off: 48 h direct payment.
          ...performanceDirectPayCreateData(
            {
              compensationType: event.defaultCompensationType,
              feeAmount: event.defaultFeeAmount,
              buyInAmount: event.defaultBuyInAmount,
            },
            paidEnabled
          ),
        },
      })
      return { application, performance }
    }).catch((err: unknown) => {
      if (isArtistOverlapError(err)) return null
      throw err
    })
    if (!txResult) return NextResponse.json(overlapConflictBody(INVITE_OVERLAP_MESSAGE), { status: 409 })
    const { application } = txResult

    notifyAfterResponse(
      () =>
        sendPushToUser(artist.userId, {
          title: "You've been invited to perform!",
          body: `${organiser.orgName} added you to the lineup for "${event.title}".`,
          url: '/dashboard/artist/events',
        }),
      'artist-invite'
    )

    // Batch 4 B2 item 1 - other open applications at the same time: one push, after the response.
    notifyBookedOverlap(prisma, sendPushToUser, notifyAfterResponse, artist.userId, artistId, eventId)

    return NextResponse.json({ id: application.id }, { status: 201 })
  } catch (err) {
    console.error('[invite-artist POST] error:', err)
    return NextResponse.json({ error: 'Failed to send invite' }, { status: 500 })
  }
}
