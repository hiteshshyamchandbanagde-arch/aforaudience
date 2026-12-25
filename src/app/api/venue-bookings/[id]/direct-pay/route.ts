import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import {
  type DirectPayAction,
  cancelConfirmedOutcome,
  storedRefundStatus,
  type CancelConfirmedOutcome,
  directRefundTransition,
  type DirectPaySide,
  directPayExpiresAt,
  directPayTransition,
  isDirectPayExpired,
  normalisePayerReference,
} from '@/lib/venue-direct-pay'
import { expireDirectPayBookings } from '@/lib/venue-direct-pay.server'
import { REFUND_CHANGED_ERROR, REFUND_CHANGED_REASON, outcomeChanged, refundDueByLabel } from '@/lib/refund-rule'
import { directPayPaidMarkedPush, directPayConfirmedPush, directPayCancelledPush, directPayCancelledOnlinePush, onlineCancelRefundLine } from '@/lib/direct-pay-honesty'
import { publicName } from '@/lib/public-name'
import { bookingPeople } from '@/lib/checkin-counts'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { notifyVenueLost } from '@/lib/venue-lost-notify.server'
import { isPaidOnline } from '@/lib/venue-online-pay'
import { refundVenueBooking } from '@/lib/venue-online-pay.server'
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { refundBlocksPaySteps, SLOT_TAKEN_MESSAGE } from '@/lib/venue-slot'

const ACTIONS: readonly DirectPayAction[] = ['markPaid', 'confirmReceived', 'cancel', 'cancelConfirmed', 'refundReceived']

/**
 * D2 - the direct-payment steps of a venue booking (AFA never collects):
 *   { action: 'markPaid', reference? }  organiser: "I've paid"     -> PAID_MARKED
 *   { action: 'confirmReceived' }       venue owner: got the money -> CONFIRMED
 *   { action: 'cancel' }                either side, before confirm -> CANCELLED
 *   { action: 'cancelConfirmed' }       either side, CONFIRMED and before fromDate
 *                                       -> CANCELLED + refund outcome (DUE / AS_AGREED)
 *   { action: 'refundReceived' }        organiser (payer): DUE | AS_AGREED -> RECEIVED
 * Expired bookings (48 h at any waiting step) are expired lazily here.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await req.json().catch(() => ({}))
    const action = body?.action as DirectPayAction
    if (!ACTIONS.includes(action)) return NextResponse.json({ error: 'Invalid action' }, { status: 400 })

    const booking = await prisma.venueBooking.findUnique({
      where: { id },
      include: {
        venue: { include: { owner: { select: { userId: true, isApproved: true } } } },
        organiser: { select: { userId: true, isApproved: true, orgName: true, user: { select: { name: true, displayName: true } } } },
      },
    })
    if (!booking || !booking.directPayStatus) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    }

    const isOrganiser = booking.organiser.userId === userId
    const isOwner = booking.venue.owner.userId === userId
    if (!isOrganiser && !isOwner) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    // One person can be on both sides (own venue): the action decides.
    const side: DirectPaySide =
      action === 'markPaid' ? (isOrganiser ? 'ORGANISER' : 'VENUE_OWNER')
      : action === 'confirmReceived' ? (isOwner ? 'VENUE_OWNER' : 'ORGANISER')
      : isOrganiser ? 'ORGANISER' : 'VENUE_OWNER'
    if (side === 'ORGANISER' && !booking.organiser.isApproved) {
      return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
    }
    if (side === 'VENUE_OWNER' && !booking.venue.owner.isApproved) {
      return NextResponse.json({ error: 'Your Venue Owner account is still pending approval' }, { status: 403 })
    }

    if (isDirectPayExpired(booking)) {
      await expireDirectPayBookings({ id: booking.id })
      return NextResponse.json({ error: 'This booking expired: the payment deadline passed.', code: 'EXPIRED' }, { status: 400 })
    }

    if (action === 'refundReceived') {
      const rt = directRefundTransition(booking.directRefundStatus, side)
      if (!rt.ok) return NextResponse.json({ error: rt.error }, { status: rt.status })
      const rr = await prisma.venueBooking.updateMany({
        where: { id: booking.id, directRefundStatus: booking.directRefundStatus },
        data: { directRefundStatus: 'RECEIVED', refundReceivedAt: new Date() },
      })
      if (rr.count === 0) {
        return NextResponse.json({ error: 'This booking just changed - refresh and try again.' }, { status: 409 })
      }
      if (booking.venue.owner.userId !== userId) {
        notifyAfterResponse(
          () =>
            sendPushToUser(booking.venue.owner.userId, {
              title: 'Refund received',
              body: `The organiser confirmed they received the refund for ${booking.venue.name}.`,
              url: '/dashboard/venue/bookings',
            }),
          'venue-direct-refundReceived'
        )
      }
      const done = await prisma.venueBooking.findUnique({ where: { id: booking.id } })
      return NextResponse.json(done)
    }

    const now = new Date()
    const t = directPayTransition(booking.directPayStatus, action, side, { fromDate: booking.fromDate, now: now.getTime() })
    if (!t.ok) return NextResponse.json({ error: t.error }, { status: t.status })

    // B1 (23 Dec) - no "I've paid" / "Confirm payment received" on a booking
    // whose online payment is being refunded, or whose slot is now taken.
    if (action === 'markPaid' || action === 'confirmReceived') {
      if (refundBlocksPaySteps(booking)) {
        return NextResponse.json({ error: 'This booking\'s online payment is being refunded.', code: 'REFUNDING' }, { status: 409 })
      }
      if (action === 'markPaid' && (await findVenueSlotConflict(booking))) {
        return NextResponse.json({ error: SLOT_TAKEN_MESSAGE, code: 'SLOT_TAKEN' }, { status: 409 })
      }
    }

    let refundOutcome: CancelConfirmedOutcome = null
    let data: Parameters<typeof prisma.venueBooking.updateMany>[0]['data']
    if (t.next === 'PAID_MARKED') {
      // A new waiting step: the owner gets a fresh 48 h to confirm.
      data = {
        directPayStatus: 'PAID_MARKED',
        paidMarkedAt: now,
        payerReference: normalisePayerReference(body?.reference),
        expiresAt: directPayExpiresAt(now.getTime()),
      }
    } else if (t.next === 'CONFIRMED') {
      // The slot is only really taken now: same overlap rule as every confirm.
      const conflicting = await findVenueSlotConflict(booking)
      if (conflicting) {
        return NextResponse.json(
          { error: 'This venue already has a confirmed booking that overlaps this slot.', code: 'SLOT_TAKEN' },
          { status: 409 }
        )
      }
      data = { status: 'CONFIRMED', directPayStatus: 'CONFIRMED', confirmedAt: now }
    } else if (action === 'cancelConfirmed') {
      // CONFIRMED means the owner confirmed receipt: that is the advance.
      // One 7-day rule (24 Dec 2026): the owner (receiver) cancelling ->
      // DUE; the organiser (payer) -> DUE at 7+ India days, else no refund.
      // Paid online: the same rule decides the refund from the owner's
      // Razorpay account (refundVenueBooking); DUE stays as the marker the
      // refund.processed webhook turns into RECEIVED.
      const cancelSide = side === 'ORGANISER' ? 'PAYER' : 'RECEIVER'
      refundOutcome = cancelConfirmedOutcome(booking.fromDate, now, isPaidOnline(booking) || booking.confirmedAt != null, cancelSide)
      // Item 6 - the popup sends what it showed; if the answer changed since
      // (midnight passed), nothing is cancelled and the popup asks again.
      if (outcomeChanged(body, refundOutcome)) {
        return NextResponse.json({ error: REFUND_CHANGED_ERROR, reason: REFUND_CHANGED_REASON, outcome: refundOutcome }, { status: 409 })
      }
      data = {
        status: 'CANCELLED',
        directPayStatus: 'CANCELLED',
        cancelledBy: side,
        cancelledAt: now,
        directRefundStatus: storedRefundStatus(refundOutcome),
      }
    } else {
      // Pre-confirm cancel: nothing was paid, so no refund status.
      data = { status: 'CANCELLED', directPayStatus: 'CANCELLED', cancelledBy: side, cancelledAt: now }
    }

    // Guarded on the step we read, so a double tap / race moves it once.
    const res = await prisma.venueBooking.updateMany({
      where: { id: booking.id, directPayStatus: booking.directPayStatus },
      data,
    })
    if (res.count === 0) {
      return NextResponse.json({ error: 'This booking just changed - refresh and try again.' }, { status: 409 })
    }

    // Side effects that used to happen on confirm now happen here.
    if (booking.eventId && t.next === 'CONFIRMED') {
      await prisma.event.updateMany({
        where: { id: booking.eventId, status: 'PENDING_APPROVAL' },
        data: { status: 'APPROVED' },
      })
    }
    if (booking.eventId && t.next === 'CANCELLED') {
      await prisma.event.updateMany({
        where: { id: booking.eventId, status: 'PENDING_APPROVAL' },
        data: { status: 'DRAFT' },
      })
    }

    // R3 - refund an online-paid booking in full (idempotent; failure logged, retryable).
    let onlineRefundFailed = false
    if (action === 'cancelConfirmed' && isPaidOnline(booking)) {
      try {
        // One clock per cancel (part B item 0): the refund step uses the same
        // `now` that decided the outcome, so midnight can't split them.
        await refundVenueBooking(booking.id, side === 'ORGANISER' ? 'organiser_cancelled' : 'owner_cancelled', undefined, now)
      } catch (err) {
        onlineRefundFailed = true
        console.error('[venue-direct-pay] online refund failed', { venueBookingId: booking.id }, err)
      }
    }

    const otherUserId = side === 'ORGANISER' ? booking.venue.owner.userId : booking.organiser.userId
    const venueName = booking.venue.name
    const paidOnlineCancel = action === 'cancelConfirmed' && isPaidOnline(booking)
    const organiserName = booking.organiser.orgName || publicName(booking.organiser.user, 'the organiser')
    const ticketsSold = action === 'cancelConfirmed' && booking.eventId
      ? (await prisma.booking.findMany({ where: { eventId: booking.eventId, status: 'CONFIRMED' }, select: { seats: true } })).reduce((n, x) => n + bookingPeople(x.seats), 0)
      : 0
    // B4 (23 Dec) - the owner cancelled a CONFIRMED booking and the event lost
    // its venue: the organiser push names the event, date and tickets sold
    // (and the online refund), and ticket holders / artists get one push each.
    const venueLostNow = action === 'cancelConfirmed' && side === 'VENUE_OWNER' && booking.eventId ? await isEventVenueLost(booking.eventId) : false
    if (venueLostNow) {
      const refundLine = paidOnlineCancel ? onlineCancelRefundLine({ to: 'ORGANISER', amount: booking.amount, organiserName, venueName, refund: refundOutcome === 'DUE' }) : null
      notifyAfterResponse(() => notifyVenueLost(booking.eventId as string, { refundLine }), 'venue-lost')
    }
    const push = paidOnlineCancel
      ? {
          // Part C - online-paid: refunded from the owner's Razorpay account; never the 15-day term.
          ...directPayCancelledOnlinePush({ to: side === 'ORGANISER' ? 'VENUE_OWNER' : 'ORGANISER', venueName, amount: booking.amount, organiserName, eventTitle: booking.eventId ? (await prisma.event.findUnique({ where: { id: booking.eventId }, select: { title: true } }))?.title : null, ticketsSold, refund: refundOutcome === 'DUE' }),
          url: side === 'ORGANISER' ? '/dashboard/venue/bookings' : '/dashboard/venue-requests',
        }
      :
      t.next === 'PAID_MARKED'
        ? { ...directPayPaidMarkedPush(venueName, booking.amount), url: '/dashboard/venue/bookings' }
        : t.next === 'CONFIRMED'
          ? { ...directPayConfirmedPush(venueName, booking.amount), url: '/dashboard/venue-requests' }
          : {
              // BUG-2612-025 - every amount through formatINR (₹7,500).
              ...directPayCancelledPush(venueName, booking.amount, refundOutcome, refundDueByLabel(now)),
              url: side === 'ORGANISER' ? '/dashboard/venue/bookings' : '/dashboard/venue-requests',
            }
    if (otherUserId !== userId && !venueLostNow) {
      notifyAfterResponse(() => sendPushToUser(otherUserId, push), `venue-direct-${action}`)
    }

    const updated = await prisma.venueBooking.findUnique({ where: { id: booking.id } })
    return NextResponse.json(onlineRefundFailed ? { ...updated, onlineRefundFailed: true } : updated)
  } catch (err) {
    console.error('Error updating direct-pay venue booking:', err)
    return NextResponse.json({ error: 'Failed to update booking' }, { status: 500 })
  }
}
