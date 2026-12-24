import { agreedScheduleOf } from '@/lib/venue-change-refund'
import { eventStartInstant } from '@/lib/refund-policy'
import { NextResponse, after } from 'next/server'
import { needsPhoneVerification } from '@/lib/phone-gate'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { OCCUPANCY_BOOKING_SELECT, holdingBookingWhere, seatsHeldBySection, toOccupancyBooking } from '@/lib/event-occupancy'
import { canAddToBooking, mergeSeatMaps, personSeatCapError, personSeatsHeld } from '@/lib/seat-rule'
import {
  createRazorpayOrder,
  razorpayCredentialsPresent,
} from '@/lib/razorpay'
import { getPlatformSettings, launchWaveBlock } from '@/lib/platform-settings'
import {
  PAID_BOOKINGS_DISABLED,
  PAID_BOOKINGS_DISABLED_MESSAGE,
  PaidBookingsDisabledError,
  assertPaidAllowed,
  isPaidBookingsEnabled,
} from '@/lib/paid-bookings'
import { deliverTicket } from '@/lib/ticket-delivery'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { payAtEntrySeatCapError } from '@/lib/pay-at-entry'
import { releaseDueForEvent, notifyDoorReleased } from '@/lib/door-release.server'
import { DOOR_RELEASE_LEAD_MIN } from '@/lib/door-release'
import { audienceUpiHoldExpiresAt } from '@/lib/audience-upi'
import { isFlagOn } from '@/lib/feature-flags'
import { onlineCheckoutTotal, onlineFeePaise } from '@/lib/razorpay-oauth-payments'
import { createOAuthBookingOrder, getOrganiserConnection } from '@/lib/razorpay-oauth-payments.server'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { venueLostBody } from '@/lib/venue-lost'

// PENDING bookings expire after this window if payment doesn't complete.
// Keeps abandoned checkouts from permanently eating capacity. 15 minutes
// is enough time for a slow first-time UPI payment plus a re-attempt on
// failure, without leaving stale reservations around forever.
const PENDING_TTL_MS = 15 * 60 * 1000

// POST /api/bookings — reserves seats and (in QA/anywhere Razorpay is
// configured) creates a Razorpay order for payment.
//
// Two-phase flow: DB transaction claims capacity + creates PENDING
// Booking, then a separate Razorpay call outside the transaction creates
// the order and a Payment row. This keeps the (fast, deterministic) DB
// work atomic without blocking on the (slower, external) Razorpay round-
// trip inside a Prisma transaction — Prisma transactions have a ~5s
// default timeout, and a slow Razorpay call could exceed it.
//
// If Razorpay creation fails after the booking is created, the booking
// is immediately marked CANCELLED so seats are released. Orphan Razorpay
// orders are harmless — they just expire on Razorpay's side.
//
// Response shape depends on whether Razorpay is configured:
//   - Configured (QA):   { booking, payment: { orderId, keyId, amount, currency } }
//                        → frontend redirects to /checkout/[bookingId]
//   - Not configured (prod today):   { booking, message }
//                        → frontend shows "reserved, payment coming" state
//
// This means the same endpoint works cleanly on both environments — prod
// keeps the Checkpoint 1 behavior until Razorpay is turned on there.
export async function POST(req: Request) {
  try {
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
    // S1b-a - W3 (tickets) gate: no new audience reservations while closed.
    // Existing bookings, ticket download, check-in, cancel/refund untouched.
    const w3 = await launchWaveBlock('W3', user.role)
    if (w3) return NextResponse.json(w3.body, { status: w3.status })
    // §9.2 finding: booking with real money and event-day logistics riding
    // on an unreachable phone was a real gap - gate it here, at the one
    // place a ticket actually gets created, rather than at login (browse-
    // first stays intact; verification is only required to *book*, not to
    // look around).
    // SMS OTP toggle (17 Nov) - waived while smsOtpEnabled is off.
    if (needsPhoneVerification(user, await getPlatformSettings())) {
      return NextResponse.json(
        { error: 'Verify your phone number before booking a ticket.', reason: 'PHONE_NOT_VERIFIED' },
        { status: 403 }
      )
    }

    const { eventId, seats, seatIds, bookingFeeOverride } = await req.json()
    if (!eventId) {
      return NextResponse.json({ error: 'Missing eventId' }, { status: 400 })
    }
    // B2 (23 Dec) - the event's confirmed venue was cancelled: no new ticket
    // booking (online, pay at entry or UPI) until a new venue is CONFIRMED.
    if (await isEventVenueLost(eventId)) {
      return NextResponse.json(venueLostBody(), { status: 409 })
    }

    // Load platform fee settings before validating the override below —
    // needed here (not just later at line ~140) because the override's
    // valid range now comes from the admin-configured band, not a
    // hardcoded constant (29 Jul, admin-configurable min/standard/max fee).
    const feeSettings = await getPlatformSettings()
    // S1a "paid bookings" master switch - free bookings are never affected.
    const paidBookingsEnabled = isPaidBookingsEnabled(feeSettings)

    // Audience-adjustable booking fee (28 Jul, band made admin-configurable
    // 29 Jul). The checkout-adjacent seat picker pre-fills the platform's
    // standard fee but lets the person move it within the admin's
    // min/max band - "the fee is optional/adjustable" needs to be true
    // and provable, not just a UI claim, so this is validated
    // server-side like any other money-bearing input (client-side
    // clamping alone is decorative, see prisma-account-style learnings
    // elsewhere in this codebase). Bad values are rejected, not silently
    // clamped - a silent clamp would mean the person sees one number in
    // the picker and gets charged a different one.
    const minFeeRupees = feeSettings.minAudienceBookingFee / 100
    const maxFeeRupees = feeSettings.maxAudienceBookingFee / 100
    let bookingFeeOverrideRupees: number | null = null
    if (bookingFeeOverride !== undefined && bookingFeeOverride !== null) {
      const n = Number(bookingFeeOverride)
      if (!Number.isFinite(n) || n < minFeeRupees || n > maxFeeRupees) {
        return NextResponse.json(
          { error: `Booking fee must be between ₹${minFeeRupees} and ₹${maxFeeRupees}` },
          { status: 400 }
        )
      }
      bookingFeeOverrideRupees = n
    }

    // §9.4 twenty-fourth amendment - NUMBERED-mode bookings send seatIds
    // instead of a section/qty map. Kept as a fully separate branch below
    // rather than folded into the seats-map shape, so the existing GA
    // path (still 100% of live traffic) is untouched by this addition.
    const isNumberedRequest = Array.isArray(seatIds)

    if (!isNumberedRequest && (!seats || typeof seats !== 'object')) {
      return NextResponse.json(
        { error: 'Missing eventId or seats' },
        { status: 400 }
      )
    }

    if (isNumberedRequest && seatIds.length === 0) {
      return NextResponse.json({ error: 'Select at least one seat' }, { status: 400 })
    }

    const requestedEntries = isNumberedRequest
      ? []
      : (Object.entries(seats).filter(
          ([, qty]) => Number(qty) > 0
        ) as [string, number][])
    if (!isNumberedRequest && requestedEntries.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one seat' },
        { status: 400 }
      )
    }

    const totalRequested = isNumberedRequest
      ? seatIds.length
      : requestedEntries.reduce((sum, [, qty]) => sum + Number(qty), 0)

    // Phase 1 — DB transaction: capacity check + PENDING booking.
    //
    // `expiresAt` is set only when we're actually going to create a
    // Razorpay order below (i.e. Razorpay is configured on this env).
    // If Razorpay isn't configured — as on prod today — we fall back to
    // the Checkpoint 1 "reserve without expiry, email when checkout is
    // live" behavior. Setting an expiry in that case would silently
    // release seats the user still thinks they hold.
    const now = new Date()
    const razorpayReady = razorpayCredentialsPresent()

    // (feeSettings already loaded above, before the override validation —
    // reused here rather than re-queried, per the original note: cheap
    // single-row query, doing it before the transaction keeps the tx pure
    // DB work and avoids the 5s timeout risk if this ever grows to an
    // external call.)

    // K2 — Route split. Captured here (read-only, outside the return
    // value) rather than re-queried after the transaction, so the split
    // decision is made from the exact same event/organiser row the
    // transaction validated against. Only an "activated" linked account is
    // used as a transfer destination - "created" (not yet bank-verified)
    // accounts can't actually receive a settlement yet, so bookings
    // against those organisers fall back to the pre-K2 behavior (full
    // amount stays on the platform account) rather than failing.
    let payoutAccountId: string | null = null
    // D1 - PAY_AT_ENTRY event: seat reserved instantly, paid to the
    // organiser at the venue. No Razorpay order, no booking fee, and not
    // gated by the S1a switch (which guards online money only).
    let atEntry = false
    // GEN-2612-022 - UPI_DIRECT event: seat held 30 min (PENDING, DIRECT)
    // while the audience pays the organiser by UPI; no booking fee, no
    // Razorpay, not gated by the S1a switch. Ticket only after the
    // organiser confirms (POST /api/bookings/[id]/upi).
    let upiDirect = false
    // BUG-2612-010 - true when the seats were added to the person's
    // existing ticket instead of a new booking.
    let mergedIntoExisting = false
    // R2 / GEN-2612-014 - set when this ONLINE event's organiser has a
    // CONNECTED Razorpay account and FLAG_RAZORPAY_CONNECT is on: the order
    // is created on the organiser's own account, with the flat buyer fee.
    let oauthOrganiserId: string | null = null
    // Batch 3 item 2 - pay-at-door bookings this transaction released.
    let doorReleasedIds: string[] = []

    const booking = await prisma.$transaction(async (tx: any) => {
      const event = await tx.event.findUnique({
        where: { id: eventId },
        include: { ticketTiers: true, venue: true, organiser: true },
      })
      if (!event || event.status !== 'APPROVED') {
        throw new Error('Event not found or not open for booking')
      }
      // Feedback (31 Jul, Hitesh device test) - booking creation never
      // checked the event's own date/time at all, so a past event could
      // be booked and paid for end-to-end (seat select -> reserve ->
      // real Razorpay checkout). Same date+startTime instant-comparison
      // pattern already used in POST /api/bookings/[id]/cancel and
      // POST /api/performances/[id]/cancel.
      // FIX-1 (24 Dec 2026): read in India time, not the server's zone.
      const eventStart = eventStartInstant(event.date, event.startTime)
      if (eventStart.getTime() <= Date.now()) {
        throw new Error('This event has already happened and can no longer be booked')
      }
      // Batch 3 item 2 (23 Dec) - unpaid pay-at-door seats due for release
      // (30 min before the start) go back on sale now, before any count,
      // under the event row lock (a late arrival re-claiming seats at the
      // door takes the same lock, so the two never oversell).
      // Only a pay-at-door show from 30 min before its start can have a due
      // release; every other booking skips the extra queries and the lock.
      if (event.paymentMode === 'PAY_AT_ENTRY' && now.getTime() >= eventStart.getTime() - DOOR_RELEASE_LEAD_MIN * 60_000) {
        doorReleasedIds = await releaseDueForEvent(tx, eventId, now)
      }
      if (event.organiser?.razorpayAccountId && event.organiser.razorpayAccountStatus === 'activated') {
        payoutAccountId = event.organiser.razorpayAccountId
      }

      atEntry = event.paymentMode === 'PAY_AT_ENTRY'
      upiDirect = event.paymentMode === 'UPI_DIRECT'
      if (upiDirect && !isFlagOn('AUDIENCE_UPI')) {
        throw new Error('Booking for this event is paused')
      }
      if (event.paymentMode === 'ONLINE' && isFlagOn('RAZORPAY_CONNECT') && event.organiserId) {
        const conn = await getOrganiserConnection(event.organiserId, tx)
        if (conn?.status === 'CONNECTED' && conn.publicToken) oauthOrganiserId = event.organiserId
      }

      // BUG-2612-010 (Hitesh, 14 Dec) - maxSeatsPerBooking is a per-person,
      // per-event cap: everything this person already holds for the show
      // (incl. a +1 pledge = their own seat) counts toward it.
      const mine = await tx.booking.findMany({
        where: { eventId, userId: user.id, ...holdingBookingWhere(now) },
        select: { ...OCCUPANCY_BOOKING_SELECT, id: true, userId: true, paymentMethod: true },
        orderBy: { createdAt: 'asc' },
      })
      const held = personSeatsHeld(
        user.id,
        mine.map((r: any) => ({ ...toOccupancyBooking(r), id: r.id, userId: r.userId })),
        [],
        now
      )
      const capError = payAtEntrySeatCapError(event.paymentMode, held + totalRequested)
      if (capError) throw new Error(capError)
      const personCapError = personSeatCapError(event, held, totalRequested)
      if (personCapError) throw new Error(personCapError)
      // One ticket per person: a confirmed pay-at-entry / free / +1 comp
      // booking takes the new seats instead of a second booking (applied
      // below only when the new seats need no online payment).
      const addTo = mine.find((r: any) => canAddToBooking(r)) || null
      const immediate = (amount: number) => (atEntry && amount > 0) || amount === 0
      const addSeats = (amount: number, subtotal: number, extra: Record<string, unknown>) => {
        mergedIntoExisting = true
        return {
          seats: mergeSeatMaps(addTo.seats, extra),
          subtotalAmount: { increment: subtotal },
          totalAmount: { increment: amount },
          ...(atEntry && amount > 0 ? { paymentMethod: 'AT_ENTRY' } : {}),
          // re-issue the ticket (PDF/email) with the new total
          deliveredAt: null,
        }
      }

      // §9.4 twenty-fourth amendment - NUMBERED path. Kept fully separate
      // from the GA capacity-check/pricing block below rather than
      // unified, since the two modes have genuinely different occupancy
      // models (per-seat rows vs. a tier-count subquery) - forcing one
      // shape onto both would make each harder to read, not easier.
      if (isNumberedRequest) {
        if (!event.venue || event.venue.seatingMode !== 'NUMBERED') {
          throw new Error('This event is not configured for numbered seating')
        }

        const requestedSeats = await tx.seat.findMany({
          where: { id: { in: seatIds }, venueId: event.venueId },
        })
        if (requestedSeats.length !== seatIds.length) {
          throw new Error('One or more selected seats are invalid')
        }

        // Occupancy is scoped to THIS event - the same physical seats
        // are reused across different events at the same venue over time.
        const heldRows = await tx.bookingSeat.findMany({
          where: {
            seatId: { in: seatIds },
            booking: {
              eventId,
              OR: [
                { status: 'CONFIRMED', doorReleasedAt: null }, // batch 3: released door seats are free
                { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              ],
            },
          },
          select: { seatId: true },
        })
        if (heldRows.length > 0) {
          throw new Error('One or more selected seats are no longer available')
        }

        let subtotalAmount = 0
        for (const s of requestedSeats) {
          // Level-aware match (28 Jul) - a same-named zone can legitimately
          // exist on two different venue levels with two different prices
          // (e.g. "General" on Ground vs Balcony). Matching by sectionName
          // alone previously meant .find() returned whichever tier row
          // happened to be first, silently charging the wrong price for
          // one of the two levels once level-scoped pricing existed.
          const tier = event.ticketTiers.find((t: any) => t.sectionName === s.tierLabel && (t.level || '') === (s.level || ''))
          if (!tier) throw new Error(`No pricing configured for section: ${s.tierLabel}${s.level ? ` (${s.level})` : ''}`)
          subtotalAmount += tier.price
        }

        const bookingFeeRupees =
          subtotalAmount > 0 && !atEntry && !upiDirect
            ? (oauthOrganiserId // R2: flat per-booking fee, not adjustable
              ? onlineFeePaise(feeSettings) / 100
              : bookingFeeOverrideRupees !== null ? bookingFeeOverrideRupees : feeSettings.audienceBookingFee / 100)
            : 0
        const totalAmount = subtotalAmount + bookingFeeRupees
        // S1a - refuse a paid ONLINE booking while the switch is off (D1: not pay-at-entry).
        if (!atEntry && !upiDirect && !oauthOrganiserId) assertPaidAllowed(Math.round(totalAmount * 100), paidBookingsEnabled)

        if (addTo && immediate(totalAmount)) {
          return tx.booking.update({
            where: { id: addTo.id },
            data: {
              ...addSeats(totalAmount, subtotalAmount, {}),
              bookingSeats: { create: seatIds.map((seatId: string) => ({ seatId })) },
            },
          })
        }

        return tx.booking.create({
          data: {
            userId: user.id,
            eventId,
            ...agreedScheduleOf(event),
            seats: {},
            subtotalAmount,
            bookingFeeAmount: bookingFeeRupees,
            totalAmount,
            ...(atEntry && totalAmount > 0
              ? { status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', expiresAt: null }
              : upiDirect && totalAmount > 0
              ? { status: 'PENDING', paymentMethod: 'DIRECT', expiresAt: audienceUpiHoldExpiresAt(now.getTime()) }
              : {
                  status: 'PENDING',
                  paymentMethod: totalAmount > 0 ? 'ONLINE' : 'NONE',
                  expiresAt:
                    (razorpayReady || oauthOrganiserId) && totalAmount > 0
                      ? new Date(now.getTime() + PENDING_TTL_MS)
                      : null,
                }),
            bookingSeats: { create: seatIds.map((seatId: string) => ({ seatId })) },
          },
        })
      }

      // Capacity uses only PENDING-not-yet-expired and CONFIRMED bookings.
      // Expired PENDING rows still exist in the DB but no longer hold
      // capacity — they'll be cleaned up by a later sweep, but the
      // capacity check must ignore them immediately so seats become
      // available the moment they expire.
      const existingBookings = await tx.booking.findMany({
        where: {
          eventId,
          OR: [
            { status: 'CONFIRMED', doorReleasedAt: null },
            {
              status: 'PENDING',
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
          ],
        },
        select: OCCUPANCY_BOOKING_SELECT,
      })
      // BUG-2612-009 - a +1 comp booking (seats {}) takes a real place at
      // the door: seatsHeldBySection counts it as 1 General, so +1 guests
      // can no longer be oversold.
      const bookedSoFar = seatsHeldBySection(existingBookings.map(toOccupancyBooking), now)

      let subtotalAmount = 0

      if (event.ticketTiers.length > 0) {
        for (const [sectionName, qty] of requestedEntries) {
          const tier = event.ticketTiers.find(
            (t: any) => t.sectionName === sectionName
          )
          if (!tier) throw new Error(`Unknown section: ${sectionName}`)
          const already = bookedSoFar[sectionName] || 0
          if (already + Number(qty) > tier.totalSeats) {
            throw new Error(`Not enough seats left in ${sectionName}`)
          }
          subtotalAmount += tier.price * Number(qty)
        }
      } else {
        // Flat-price event, single implicit "General" section.
        const already = bookedSoFar['General'] || 0
        if (already + totalRequested > event.totalSeats) {
          throw new Error('Not enough seats left')
        }
        subtotalAmount = event.isFree
          ? 0
          : (event.ticketPrice || 0) * totalRequested
      }

      // Audience booking fee — only charged on paid bookings. Free
      // events (subtotalAmount === 0) never see a fee, per the About
      // page's "we don't tax the scene" promise applied at the extreme:
      // if the ticket costs nothing, the platform takes nothing.
      // Fee stored in paise on PlatformSettings; convert to rupees here
      // to keep Booking's Float columns consistent. Person-chosen
      // override (validated above) takes priority over the platform
      // default when present — see comment at the top of this handler.
      const bookingFeeRupees =
        subtotalAmount > 0 && !atEntry && !upiDirect
          ? (oauthOrganiserId // R2: flat per-booking fee, not adjustable
              ? onlineFeePaise(feeSettings) / 100
              : bookingFeeOverrideRupees !== null ? bookingFeeOverrideRupees : feeSettings.audienceBookingFee / 100)
          : 0
      const totalAmount = subtotalAmount + bookingFeeRupees
      // S1a - refuse a paid ONLINE booking (rolls the tx back) while the
      // switch is off. D1: pay-at-entry moves no money through AFA.
      if (!atEntry && !upiDirect && !oauthOrganiserId) assertPaidAllowed(Math.round(totalAmount * 100), paidBookingsEnabled)

      if (addTo && immediate(totalAmount)) {
        return tx.booking.update({
          where: { id: addTo.id },
          data: addSeats(totalAmount, subtotalAmount, seats),
        })
      }

      return tx.booking.create({
        data: {
          userId: user.id,
          eventId,
          ...agreedScheduleOf(event),
          seats,
          subtotalAmount,
          bookingFeeAmount: bookingFeeRupees,
          totalAmount,
          ...(atEntry && totalAmount > 0
            ? { status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', expiresAt: null }
            : upiDirect && totalAmount > 0
            ? { status: 'PENDING', paymentMethod: 'DIRECT', expiresAt: audienceUpiHoldExpiresAt(now.getTime()) }
            : {
                status: 'PENDING',
                paymentMethod: totalAmount > 0 ? 'ONLINE' : 'NONE',
                expiresAt:
                  (razorpayReady || oauthOrganiserId) && totalAmount > 0
                    ? new Date(now.getTime() + PENDING_TTL_MS)
                    : null,
              }),
        },
      })
    })
    // Batch 3 item 2 - one push per holder and guest of each released booking.
    notifyDoorReleased(doorReleasedIds)

    // D1 - pay-at-entry: already CONFIRMED in the tx. Ticket issued like a
    // free ticket; the amount is paid to the organiser at the venue.
    if (booking.paymentMethod === 'AT_ENTRY') {
      const ticketCode = await ensureTicketCode(booking.id)
      after(() => deliverTicket(booking.id))
      return NextResponse.json(
        {
          booking: { ...booking, ticketCode },
          message: mergedIntoExisting
            ? 'Seats added to your ticket. Pay the organiser at entry (cash/UPI).'
            : 'Seats reserved. Pay the organiser at entry (cash/UPI).',
          merged: mergedIntoExisting,
        },
        { status: 201 }
      )
    }

    // GEN-2612-022 - UPI direct: seats held, no ticket yet. The client
    // sends the audience to /tickets/upi/[id] (UPI QR + "I've paid").
    if (booking.paymentMethod === 'DIRECT') {
      return NextResponse.json(
        { booking, upi: true, message: 'Seats held for 30 minutes. Pay the organiser by UPI, then tap "I\'ve paid".' },
        { status: 201 }
      )
    }

    // Free event — no payment needed. Confirm immediately.
    if (booking.totalAmount === 0) {
      const confirmed = await prisma.booking.update({
        where: { id: booking.id },
        data: { status: 'CONFIRMED', expiresAt: null },
      })
      const ticketCode = await ensureTicketCode(booking.id)
      // Fire ticket delivery via after() — same reasoning as the paid
      // confirm route: the audience response shouldn't block on Resend/
      // PDF generation, but a bare un-awaited call risks Vercel freezing
      // the runtime before delivery (and the milestone push nested
      // inside it) actually completes.
      after(() => deliverTicket(booking.id))
      return NextResponse.json(
        {
          booking: { ...confirmed, ticketCode },
          message: mergedIntoExisting ? "Seats added to your ticket." : "You're in! Free entry confirmed.",
          merged: mergedIntoExisting,
        },
        { status: 201 }
      )
    }

    // R2 / GEN-2612-014 - order on the organiser's connected account
    // (OAuth). Checkout opens with their public_token as `key`.
    if (oauthOrganiserId && booking.paymentMethod === 'ONLINE') {
      const ticketsPaise = Math.round(booking.subtotalAmount * 100)
      const feePaise = Math.round(booking.bookingFeeAmount * 100)
      const totals = onlineCheckoutTotal(ticketsPaise, 1, feePaise)
      try {
        const order = await createOAuthBookingOrder({ bookingId: booking.id, eventId, organiserId: oauthOrganiserId, totals })
        return NextResponse.json(
          {
            booking,
            payment: { orderId: order.orderId, keyId: order.keyId, amount: order.amount, currency: order.currency, feePaise },
          },
          { status: 201 }
        )
      } catch (err) {
        console.error('[bookings.POST] OAuth order creation failed:', err)
        await prisma.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } }).catch(() => {})
        return NextResponse.json(
          { error: "Couldn't set up payment. Your seats have been released — please try again." },
          { status: 502 }
        )
      }
    }

    // Paid event — Razorpay path if configured, fallback message if not.
    if (!razorpayReady) {
      // Prod today: payment not turned on. Keep the Checkpoint 1
      // behavior — booking is reserved without expiry, we'll email
      // when checkout goes live.
      return NextResponse.json(
        {
          booking,
          message:
            "Seats reserved. Online payment isn't live yet — we'll email you when checkout is ready to complete your booking.",
        },
        { status: 201 }
      )
    }

    // Phase 2 — Razorpay order creation (outside the transaction).
    // amount is stored in PAISE (integer). totalAmount above is in rupees
    // as a float (existing schema convention on Booking), so multiply by
    // 100 and round to be safe against float representation quirks.
    const amountPaise = Math.round(booking.totalAmount * 100)
    // Ticket subtotal only - NOT totalAmount. The booking fee (the
    // difference between the two) is what stays with the platform; it
    // must never be part of the organiser's transfer.
    const organiserSharePaise = Math.round(booking.subtotalAmount * 100)

    try {
      const order = await createRazorpayOrder({
        amount: amountPaise,
        currency: 'INR',
        receiptPrefix: 'bkg',
        notes: {
          bookingId: booking.id,
          userId: user.id.slice(0, 40),
          eventId: eventId.slice(0, 40),
        },
        transfers:
          payoutAccountId && organiserSharePaise > 0
            ? [{ account: payoutAccountId, amount: organiserSharePaise, currency: 'INR' }]
            : undefined,
      })

      await prisma.payment.create({
        data: {
          bookingId: booking.id,
          razorpayOrderId: order.orderId,
          amount: amountPaise,
          currency: order.currency,
          status: 'CREATED',
        },
      })

      return NextResponse.json(
        {
          booking,
          payment: {
            orderId: order.orderId,
            keyId: order.keyId,
            amount: amountPaise,
            currency: order.currency,
          },
        },
        { status: 201 }
      )
    } catch (err) {
      // Razorpay failed after we already reserved seats. Release them
      // immediately by cancelling the booking so we don't hold capacity
      // on an event the user can't actually pay for.
      console.error('[bookings.POST] Razorpay order creation failed:', err)
      await prisma.booking
        .update({ where: { id: booking.id }, data: { status: 'CANCELLED' } })
        .catch(() => {
          // If even the cancel fails, the 15-min TTL will clean up.
        })
      return NextResponse.json(
        {
          error:
            "Couldn't set up payment. Your seats have been released — please try again.",
        },
        { status: 502 }
      )
    }
  } catch (err) {
    if (err instanceof PaidBookingsDisabledError) {
      return NextResponse.json(
        { error: PAID_BOOKINGS_DISABLED_MESSAGE, code: PAID_BOOKINGS_DISABLED },
        { status: 403 }
      )
    }
    const message =
      err instanceof Error ? err.message : 'Failed to reserve seats'
    console.error('Error creating booking:', message)
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
