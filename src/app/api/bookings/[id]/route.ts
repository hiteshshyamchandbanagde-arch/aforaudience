import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { PUBLIC_LINEUP_WHERE } from '@/lib/public-lineup'
import { getPublicKeyId, refundPayment } from '@/lib/razorpay'
import { oauthCheckoutKey, refundOAuthBooking } from '@/lib/razorpay-oauth-payments.server'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { buyerCancelRefundPaise, oauthBuyerRefundPreview } from '@/lib/razorpay-oauth-payments'
import { getSupporterCount, bookingSections, holdingBookingWhere } from '@/lib/event-occupancy'
import { resolveSupportedArtistName, bookingSeatCount, paidSeatsBooked } from '@/lib/contribution-line'
import { CHECKED_IN_CANCEL_ERROR, computeRefund, eventStartInstant, isCheckedIn, type RefundTier } from '@/lib/refund-policy'
import { REFUND_CHANGED_ERROR, REFUND_CHANGED_REASON, refundAnswerChanged } from '@/lib/refund-rule'
import { notifyOrganiserOfCancel } from '@/lib/booking-cancel-push.server'
import { cancelBlockedAtDoor } from '@/lib/door-entry-payment'
import { claimConfirmedBooking } from '@/lib/refund-claim'
import { organiserCancelRefundPaise } from '@/lib/razorpay-oauth-payments'
import { SCHEDULE_CHANGE_REFUND_REASON, VENUE_CHANGE_OFFER_CLOSED, VENUE_CHANGE_REFUND_REASON, holderRefundOffer, holderRefundReason, venueChangeRefundAmount, type HolderOffer } from '@/lib/venue-change-refund'

// B4 (23 Dec 2026) - the full-refund offer for one booking: venue lost or
// moved, else (B4 part 2) the date, time or city changed.
async function loadVenueChangeOffer(
  b: { status: string; createdAt: Date; checkedInAt?: Date | null; agreedStartAt?: Date | null; agreedCity?: string | null; eventId: string; event: { date: Date; startTime: string; scheduleChangedAt?: Date | null; venueId?: string | null } },
  now: Date,
): Promise<HolderOffer> {
  const venueBookings = await prisma.venueBooking.findMany({ where: { eventId: b.eventId }, select: { status: true, confirmedAt: true, venueId: true } })
  const venue = b.event.venueId ? await prisma.venue.findUnique({ where: { id: b.event.venueId }, select: { city: true } }) : null
  return holderRefundOffer({ booking: b, event: { ...b.event, venue }, venueBookings, now })
}

// GET /api/bookings/[id]
//
// Returns the booking + attached payment info the checkout page needs
// to open Razorpay Checkout. Auth-gated (owner or admin), and includes
// a computed `isExpired` flag so the checkout page can show an "your
// reservation expired" state without duplicating the TTL math.
//
// The publishable Razorpay key ID is echoed in the response so the
// checkout page doesn't need to hit a second endpoint just to open the
// modal. Never returns the secret.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: (session.user as any).id },
    })
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        event: {
          include: {
            venue: true,
            ticketTiers: true,
            // Contribution-moment screen (post-confirm) - first confirmed
            // lineup slot names the show, same "headliner" read as
            // EventDetailClientPage.tsx. See resolveArtistName().
            lineup: {
              where: PUBLIC_LINEUP_WHERE,
              include: { artist: { include: { user: { select: { displayName: true, name: true } } } } },
              orderBy: { slot: 'asc' },
              take: 1,
            },
            // 30 Nov follow-up - "supporting {organiser}'s show" when no artist.
            organiser: { select: { orgName: true, user: { select: { displayName: true, name: true } } } },
          },
        },
        // 30 Nov follow-up - a +1 booking supports that performance's artist.
        plusOnes: {
          include: { performance: { include: { artist: { include: { user: { select: { displayName: true, name: true } } } } } } },
          orderBy: { createdAt: 'asc' },
        },
        payment: true,
        // Numbered-venue bookings store `seats: {}` (empty) by design -
        // the real per-seat picks live here instead. Without this include,
        // the checkout page had no data path to show which seats were
        // booked. See §9.2 "checkout page missing seat/zone breakdown",
        // 22 Jul.
        bookingSeats: { include: { seat: true } },
      },
    })
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    }
    if (booking.userId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const now = new Date()
    const isExpired =
      booking.status === 'PENDING' &&
      booking.expiresAt !== null &&
      booking.expiresAt < now

    // Price resolved by matching (level, Seat.tierLabel) to
    // (TicketTier.level, TicketTier.sectionName) - same rule as
    // GET /api/events/[id]/seats and POST /api/bookings' NUMBERED price
    // resolution (both fixed for this in PR #252). This route was missed
    // in that pass despite its own comment claiming otherwise - found
    // live (28 Jul) testing a venue with same-named zones on two levels
    // at very different prices: the actual charge (booking.subtotalAmount,
    // computed at order-creation time) was correct, but this checkout
    // page showed the WRONG per-seat price for one of the two levels
    // (whichever level's TicketTier row happened to overwrite the other
    // in a name-only Map), and the line items didn't even sum to the
    // page's own Total.
    const priceByTier = new Map(
      booking.event.ticketTiers.map((t: { level: string; sectionName: string; price: number }) => [`${t.level || ''}::${t.sectionName}`, t.price])
    )
    const numberedSeats = booking.bookingSeats.map((bs: { seat: { tierLabel: string; level: string; row: string; number: string } }) => ({
      tierLabel: bs.seat.tierLabel,
      level: bs.seat.level,
      row: bs.seat.row,
      number: bs.seat.number,
      price: priceByTier.get(`${bs.seat.level || ''}::${bs.seat.tierLabel}`) ?? null,
    }))

    // Contribution-moment screen (post-confirm) needs a live "N people
    // supporting this show" count - never the Figma mockup's hardcoded 43.
    const supporterCount = await getSupporterCount(booking.event)
    const holdVenueLost = await isEventVenueLost(booking.eventId)
    // Null when neither a +1 artist nor a headliner exists - the screen then
    // names the organiser, else "the show at {event}" (contribution-line.ts).
    const artistName = resolveSupportedArtistName(
      booking.plusOnes.map((p) => p.performance.artist.user),
      booking.event.lineup
    )
    // GEN-2612-016 - the You're-going screen counts SEATS: this
    // booking's, the event's live total (CONFIRMED + unexpired PENDING,
    // same rule as occupancy), whether this is the first booking, and
    // what is left (null when the event has no capacity set).
    const holding = await prisma.booking.findMany({
      where: { eventId: booking.eventId, ...holdingBookingWhere(now) },
      select: { id: true, status: true, seats: true, _count: { select: { bookingSeats: true, plusOnes: true } } },
    })
    const seatsOf = (b: { status: string; seats: unknown; _count: { bookingSeats: number; plusOnes: number } }) =>
      bookingSeatCount(b._count.bookingSeats, bookingSections({ status: b.status, seats: b.seats, plusOnes: b._count.plusOnes }))
    const thisSeats = bookingSeatCount(numberedSeats.length, bookingSections({ status: booking.status, seats: booking.seats, plusOnes: booking.plusOnes.length }))
    const totalSeatsBooked = holding.reduce((sum: number, b: Parameters<typeof seatsOf>[0]) => sum + seatsOf(b), 0)
    const isFirstBooking = !holding.some((b: { id: string }) => b.id !== booking.id)
    // B6 item 7 - the "seats booked so far" line counts paid seats only.
    const paidSeats = paidSeatsBooked(holding.map((b: Parameters<typeof seatsOf>[0]) => ({
      status: b.status,
      numberedSeats: b._count.bookingSeats,
      sections: bookingSections({ status: b.status, seats: b.seats, plusOnes: 0 }),
    })))
    const seatsLeft = booking.event.totalSeats > 0 ? Math.max(0, booking.event.totalSeats - totalSeatsBooked) : null
    const organiserName =
      booking.event.organiser?.orgName?.trim() ||
      booking.event.organiser?.user.displayName ||
      booking.event.organiser?.user.name ||
      null

    return NextResponse.json({
      booking: {
        id: booking.id,
        status: booking.status,
        seats: booking.seats,
        numberedSeats,
        totalAmount: booking.totalAmount,
        // 30 Nov 2026 - the "You're going" screen says "pay ₹X at entry" for AT_ENTRY.
        paymentMethod: booking.paymentMethod,
        subtotalAmount: booking.subtotalAmount,
        bookingFeeAmount: booking.bookingFeeAmount,
        expiresAt: booking.expiresAt,
        isExpired,
        createdAt: booking.createdAt,
        // BUG-2612-028 - set only once the ticket email really went; the
        // You're-going screen says "emailed" only then.
        deliveredAt: booking.deliveredAt,
        // GEN-2612-016 - seats in this booking / first booking for the event.
        seatCount: thisSeats,
        isFirstBooking,
        // BUG-2609-086 - the My Tickets cancel sheet shows these exact
        // numbers (paid / refund / booking fee), computed here by the
        // same helper PATCH refunds with.
        // B4 - "Keep my ticket" / "Get a full refund (₹X)" (fee included).
        venueChangeRefund: await loadVenueChangeOffer(booking, now).then((o) => (o.open ? { kind: o.kind, amount: venueChangeRefundAmount(booking), ...(o.kind === 'schedule_changed' ? { until: o.until } : {}) } : null)),
        refundPreview: booking.payment?.razorpayAccountId
          ? oauthBuyerRefundPreview(booking, eventStartInstant(booking.event.date, booking.event.startTime), now) // R2: fee kept
          : computeRefund(booking, eventStartInstant(booking.event.date, booking.event.startTime), now),
        event: {
          id: booking.event.id,
          title: booking.event.title,
          date: booking.event.date,
          startTime: booking.event.startTime,
          endTime: booking.event.endTime,
          // B5 - never the cancelled venue's name/address while the venue is lost.
          venueLost: holdVenueLost,
          venue: booking.event.venue && !holdVenueLost
            ? {
                name: booking.event.venue.name,
                city: booking.event.venue.city,
              }
            : null,
          supporterCount,
          // GEN-2612-016
          seatsBooked: paidSeats,
          seatsLeft,
          artistName,
          organiserName,
        },
      },
      // B2 (23 Dec) - no checkout for an existing hold while the venue is lost.
      venueLost: holdVenueLost,
      payment: booking.payment && !(holdVenueLost && booking.status === 'PENDING')
        ? {
            razorpayOrderId: booking.payment.razorpayOrderId,
            amount: booking.payment.amount,
            currency: booking.payment.currency,
            status: booking.payment.status,
            // R2 - an order on the organiser's connected account opens
            // Checkout with their OAuth public_token, not the platform key.
            keyId: booking.payment.razorpayAccountId
              ? await oauthCheckoutKey(booking.event.organiserId)
              : getPublicKeyId(),
            feePaise: booking.payment.platformFeePaise,
          }
        : null,
    })
  } catch (err) {
    console.error('Error loading booking:', err)
    return NextResponse.json({ error: 'Failed to load booking' }, { status: 500 })
  }
}

// Razorpay refund notes (one 7-day rule, 24 Dec 2026).
const TIER_NOTE: Record<RefundTier, string> = {
  past: 'past',
  free: 'free',
  atEntry: 'pay at entry',
  full: '>=7 days',
  under7: '<7 days',
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { event: true, payment: true },
    })
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    }
    if (booking.userId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // B4 (23 Dec 2026) - a ticket already used at the door can't be cancelled.
    if (isCheckedIn(booking)) {
      return NextResponse.json({ error: CHECKED_IN_CANCEL_ERROR }, { status: 409 })
    }
    // B4 - { reason: 'venue_changed' }: the holder leaves after a venue
    // change; full refund incl. the fee (not a buyer-cancel tier).
    const body = await req.json().catch(() => ({}))
    // B4 part 2 - { reason: 'schedule_changed' }: same full refund after a
    // date, time or city change. Either reason is checked against the
    // booking's one open offer; the recorded reason is the offer's own.
    const venueChange = body?.reason === VENUE_CHANGE_REFUND_REASON || body?.reason === SCHEDULE_CHANGE_REFUND_REASON
    const offer = venueChange ? await loadVenueChangeOffer(booking, new Date()) : null
    if (venueChange && !offer?.open) {
      return NextResponse.json({ error: VENUE_CHANGE_OFFER_CLOSED }, { status: 400 })
    }
    const fullRefundReason = offer ? holderRefundReason(offer) : VENUE_CHANGE_REFUND_REASON

    // PENDING (unpaid reservation) - unchanged from the original
    // behavior, nothing to refund since nothing was ever charged.
    // GEN-2612-022 - once the audience told the organiser "I've paid" (UPI
    // direct), only the organiser can settle it (confirm / not received).
    if (booking.status === 'PENDING' && booking.paymentMethod === 'DIRECT' && booking.upiPaidMarkedAt) {
      return NextResponse.json({ error: 'Payment is marked as sent. The organiser confirms or declines it.' }, { status: 400 })
    }
    if (booking.status === 'PENDING') {
      const updated = await prisma.booking.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
      return NextResponse.json(updated)
    }

    if (booking.status !== 'CONFIRMED') {
      return NextResponse.json({ error: `Can't cancel a booking that's already ${booking.status.toLowerCase()}` }, { status: 400 })
    }

    // B7 FIX-1 (Hitesh, 23 Dec) - once paid at the door, or once the buyer or
    // any guest has entered, the buyer cannot cancel online.
    if (user.role !== 'ADMIN') {
      const guestsIn = await prisma.companionTag.count({ where: { bookingId: id, status: 'ACCEPTED', checkedInAt: { not: null } } })
      const usedAtDoor = cancelBlockedAtDoor(booking, guestsIn)
      if (usedAtDoor) return NextResponse.json({ error: usedAtDoor, reason: 'USED_AT_DOOR' }, { status: 400 })
    }

    const now = new Date()
    const eventStart = eventStartInstant(booking.event.date, booking.event.startTime)
    if (eventStart.getTime() <= now.getTime()) {
      return NextResponse.json({ error: "This event has already happened - it can't be cancelled." }, { status: 400 })
    }

    // One 7-day rule, item 6 - the popup sends the refund it showed. If the
    // answer changed since (midnight passed), nothing is cancelled: 409 with
    // the new amount, and the popup asks again.
    if (!venueChange && body && 'expectedRefund' in body) {
      const nowRefund = booking.totalAmount <= 0 || !booking.payment
        ? 0
        : booking.payment.razorpayAccountId
          ? buyerCancelRefundPaise(Math.round(booking.subtotalAmount * 100), eventStart, now).refundPaise / 100
          : computeRefund(booking, eventStart, now).refund
      if (refundAnswerChanged(body.expectedRefund, nowRefund)) {
        return NextResponse.json({ error: REFUND_CHANGED_ERROR, reason: REFUND_CHANGED_REASON, refund: nowRefund }, { status: 409 })
      }
    }

    // Free events (totalAmount 0, no Payment row) - nothing to refund,
    // just release the seat.
    if (booking.totalAmount <= 0 || !booking.payment) {
      const updated = await prisma.booking.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), refundAmount: 0 },
      })
      notifyOrganiserOfCancel(id, venueChange ? fullRefundReason : null) // GEN-2612-021
      return NextResponse.json(updated)
    }

    // R2 / GEN-2612-014 - paid into the organiser's connected Razorpay
    // account: the ticket part is refunded per the refund tiers through the
    // organiser's token; the AforAudience fee is kept. Same claim-first
    // double-refund guard as below (booking CONFIRMED -> REFUNDED/CANCELLED).
    if (booking.payment.razorpayAccountId) {
      const ticketsPaise = Math.round(booking.subtotalAmount * 100)
      const { refundPaise } = venueChange
        ? { refundPaise: organiserCancelRefundPaise(booking.payment.amount) }
        : buyerCancelRefundPaise(ticketsPaise, eventStart, now)
      if (refundPaise > 0 && (!booking.payment.razorpayPaymentId || (booking.payment.status !== 'VERIFIED' && booking.payment.status !== 'WEBHOOK_CONFIRMED'))) {
        return NextResponse.json({ error: 'This booking has no confirmed payment to refund - contact support.' }, { status: 400 })
      }
      const claimed = await claimConfirmedBooking(prisma, id, { status: refundPaise > 0 ? 'REFUNDED' : 'CANCELLED', cancelledAt: new Date(), refundAmount: refundPaise / 100 })
      if (!claimed) {
        return NextResponse.json({ error: 'This booking was already cancelled.' }, { status: 400 })
      }
      let refundPendingPaise = 0
      if (refundPaise > 0) {
        try {
          await refundOAuthBooking({ bookingId: id, organiserId: booking.event.organiserId, amountPaise: refundPaise, reason: venueChange ? fullRefundReason : 'buyer_cancelled' })
        } catch (refundErr) {
          // R2 fix (22 Dec) - the cancel stands and the refund stays owed
          // (Payment refundStatus FAILED, retried hourly by the cron); the
          // ticket reads "Refund of ₹X pending" until Razorpay pays it.
          console.error('OAuth refund failed, kept as owed (FAILED):', refundErr)
          const p = await prisma.payment.findUnique({ where: { bookingId: id }, select: { refundStatus: true } })
          if (p?.refundStatus !== 'FAILED') {
            // Not recorded as owed (e.g. no payment id) - roll back as before.
            await prisma.booking.update({ where: { id }, data: { status: 'CONFIRMED', cancelledAt: null, refundAmount: null } })
            return NextResponse.json({ error: 'Refund could not be processed right now - please try again or contact support.' }, { status: 502 })
          }
          await prisma.booking.update({ where: { id }, data: { status: 'CANCELLED', refundAmount: 0 } })
          refundPendingPaise = refundPaise
        }
      }
      notifyOrganiserOfCancel(id, venueChange ? fullRefundReason : null) // GEN-2612-021
      const updatedBooking = await prisma.booking.findUnique({ where: { id } })
      return NextResponse.json(refundPendingPaise > 0 ? { ...updatedBooking, refundPending: { paise: refundPendingPaise } } : updatedBooking)
    }

    const computed = computeRefund(booking, eventStart, now)
    const refundAmount = venueChange ? venueChangeRefundAmount(booking) : computed.refund
    const tier = computed.tier

    if (refundAmount <= 0) {
      // <7-day tier - real cancellation, genuinely no refund. No
      // Razorpay call needed.
      const updated = await prisma.booking.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), refundAmount: 0 },
      })
      notifyOrganiserOfCancel(id, venueChange ? fullRefundReason : null) // GEN-2612-021
      return NextResponse.json(updated)
    }

    if (booking.payment.status !== 'VERIFIED' && booking.payment.status !== 'WEBHOOK_CONFIRMED') {
      return NextResponse.json({ error: 'This booking has no confirmed payment to refund - contact support.' }, { status: 400 })
    }
    if (!booking.payment.razorpayPaymentId) {
      return NextResponse.json({ error: 'No payment record found to refund - contact support.' }, { status: 400 })
    }

    // Double-refund guard: only proceed to the real Razorpay call if
    // this update actually flips a still-CONFIRMED row. A retried or
    // double-clicked request that loses this race gets count:0 and
    // stops here, before ever reaching Razorpay a second time - same
    // guarded-updateMany pattern as the wallet race-condition fix
    // (PR #183). Status is set to REFUNDED optimistically; if the
    // Razorpay call below fails, it's rolled back to CONFIRMED so the
    // booking isn't left in a false "refunded but no money moved" state.
    const claim = await claimConfirmedBooking(prisma, id, { status: 'REFUNDED', cancelledAt: new Date(), refundAmount })
    if (!claim) {
      return NextResponse.json({ error: 'This booking was already cancelled.' }, { status: 400 })
    }

    try {
      const refund = await refundPayment({
        razorpayPaymentId: booking.payment.razorpayPaymentId,
        amount: Math.round(refundAmount * 100), // paise, same unit as order creation
        bookingId: booking.id,
        notes: { tier: venueChange ? fullRefundReason : TIER_NOTE[tier], bookingId: booking.id },
      })
      const updated = await prisma.booking.update({
        where: { id },
        data: { razorpayRefundId: refund.refundId },
      })
      notifyOrganiserOfCancel(id, venueChange ? fullRefundReason : null) // GEN-2612-021
      return NextResponse.json(updated)
    } catch (refundErr) {
      console.error('Razorpay refund failed, rolling back booking status:', refundErr)
      await prisma.booking.update({
        where: { id },
        data: { status: 'CONFIRMED', cancelledAt: null, refundAmount: null },
      })
      return NextResponse.json({ error: 'Refund could not be processed right now - please try again or contact support.' }, { status: 502 })
    }
  } catch (err) {
    console.error('Error cancelling booking:', err)
    return NextResponse.json({ error: 'Failed to cancel booking' }, { status: 500 })
  }
}
