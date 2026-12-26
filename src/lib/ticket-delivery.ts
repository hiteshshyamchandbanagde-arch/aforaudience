import prisma from "@/lib/prisma"
import { bookingSections } from "@/lib/event-occupancy"
import { generateTicketPdf, TicketData } from "@/lib/ticket-pdf"
import { ticketDoorReleaseNote } from "@/lib/door-release"
import { formatSeatLabels } from "@/lib/seat-labels"
import { sendTicketEmail } from "@/lib/email"
import { sendPushToUser } from "@/lib/push"
import { buildTicketSalePush, personName, type BookingFacts, type SalesMilestone } from "@/lib/push-messages"
import { ensureTicketCode } from "@/lib/assign-ticket-code"
import { onBookingConfirmedGuests } from "@/lib/guest-seat.server"
import { formatClock, formatDate } from "@/lib/format-date"
import QRCode from "qrcode"
import { DELIVERY_SENDING, deliveryClaimWhere, deliveryResult } from "@/lib/ticket-delivery-state"

// ---------------------------------------------------------------------------
// Ticket delivery orchestrator.
//
// Single-flight semantics: this is called from three paths:
//   1. /api/bookings/[id]/confirm       — browser HMAC verify (paid)
//   2. /api/payments/webhook            — server-to-server webhook (paid)
//   3. /api/bookings           (POST)   — free event auto-confirm
//
// Paths 1 and 2 may fire for the same booking within the same second —
// deliberately, that's the belt-and-suspenders design — but the audience
// must only receive ONE email. Path 3 is single-caller (no webhook for
// free events) but still uses the same claim for consistency and to be
// robust if the endpoint is ever retried.
//
// Concurrency control: we claim delivery atomically with a conditional
// update (deliveredAt IS NULL and no attempt in flight; BUG-2612-028
// marks the attempt with deliveryError = SENDING). If
// the update affects 0 rows, someone else already claimed it and we bail.
// If it affects 1 row, we own the delivery attempt.
//
// The claim lives on Booking (not Payment) so free events — which have
// no Payment row at all — participate in the same guarantee. Previously
// the claim was on Payment.updateMany, which silently no-op'd for free
// events. See Master Design Doc §9.2 / EPIC M for the history.
//
// Delivery is non-blocking to the caller. The confirm endpoint returns
// success to the user the moment the DB transaction commits — waiting
// for Resend to accept the email would tie the "You're in!" screen to
// third-party latency, and worse, could roll back the confirmation on
// a transient delivery error (which would be wrong — the user paid).
//
// Errors are captured to `Booking.deliveryError` so an admin retry
// endpoint (future work) can act on them.
// ---------------------------------------------------------------------------

/**
 * Attempts to deliver the ticket for a booking. Idempotent: safe to call
 * multiple times; second call short-circuits on the deliveredAt claim.
 *
 * Works for both paid and free events — the claim is on Booking, not
 * Payment, so absence of a Payment row does not skip delivery.
 *
 * NEVER throws. Deliberately swallows errors after logging them — the
 * caller's control flow (transitioning a booking to CONFIRMED) is
 * durable and must not be affected by delivery outcomes.
 */
export async function deliverTicket(bookingId: string): Promise<void> {
  try {
    // Claim delivery. updateMany because update() would throw on 0
    // rows; we want the graceful "someone else has it" branch.
    // BUG-2612-028 - the claim marks the attempt (deliveryError =
    // SENDING); deliveredAt is set only once the email really went
    // (src/lib/ticket-delivery-state.ts).
    const claim = await prisma.booking.updateMany({
      // GEN-2612-022 - a UPI-direct booking gets its ticket only once the
      // organiser has confirmed the payment (status CONFIRMED).
      where: { ...deliveryClaimWhere(bookingId), NOT: { paymentMethod: 'DIRECT', status: { not: 'CONFIRMED' } } },
      data: {
        deliveryError: DELIVERY_SENDING,
      },
    })
    if (claim.count === 0) {
      // Someone else beat us to it, or the booking doesn't exist.
      // Either way we're done.
      return
    }

    // Safety net for bookings confirmed before BUG-2609-053 (admin
    // redelivery) - the confirm paths already assigned one.
    await ensureTicketCode(bookingId)

    // B3 (23 Dec) - guests tagged at checkout are told only once the
    // booking is CONFIRMED; a guest seat the buyer held elsewhere for this
    // event goes back to its host. Never throws.
    await onBookingConfirmedGuests(bookingId)

    // Load the booking + user + event for the email/PDF.
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        user: true,
        event: { include: { venue: true, organiser: true } },
        bookingSeats: { include: { seat: true } },
        _count: { select: { plusOnes: true } },
      },
    })
    if (!booking) {
      await recordFailure(bookingId, "Booking disappeared between claim and read")
      return
    }
    if (!booking.user?.email) {
      await recordFailure(bookingId, "User has no email address on file")
      return
    }

    // Organiser milestone notifications - awaited (not fire-and-forget)
    // so deliverTicket's own returned promise doesn't resolve before this
    // finishes. Callers now wrap the whole deliverTicket(...) call in
    // after(), which only guarantees completion of what this function's
    // promise actually waits for - an un-awaited call in here would
    // silently reintroduce the exact bug this was built to fix, just one
    // level deeper. B6 item 8 (23 Dec, Hitesh): one push per ticket sale;
    // first sale / 50% / sold-out only change its title.
    await notifySalesMilestone(
      booking.eventId,
      booking.event.organiser.userId,
      booking.event.totalSeats,
      booking.seats as Record<string, number>,
      // GEN-2612-020 - the push names who booked what, for how much.
      {
        name: personName(booking.user),
        seats: booking.bookingSeats.length > 0
          ? booking.bookingSeats.length
          : Object.values(bookingSections({ status: booking.status, seats: booking.seats, plusOnes: booking._count.plusOnes })).reduce((s, n) => s + n, 0),
        eventTitle: booking.event.title,
        totalAmount: Number(booking.totalAmount) || 0,
        paymentMethod: booking.paymentMethod,
        // B6 item 8 - ticket sales without the AforAudience fee.
        ticketSales: Number(booking.subtotalAmount) || 0,
      }
    ).catch((err) => console.error('[push] sales-milestone notify failed', err))

    const ticketData: TicketData = {
      bookingId: booking.id,
      ticketCode: booking.ticketCode,
      eventTitle: booking.event.title,
      eventDate: booking.event.date,
      eventStartTime: booking.event.startTime,
      eventEndTime: booking.event.endTime,
      venueName: booking.event.venue?.name ?? null,
      venueCity: booking.event.venue?.city ?? null,
      // BUG-2612-009 - a +1 comp booking stored before the fix has seats {}:
      // show it as General · 1, not "—".
      seats: bookingSections({ status: booking.status, seats: booking.seats, plusOnes: booking._count.plusOnes }),
      seatLabels: formatSeatLabels(booking.bookingSeats.map((bs: { seat: { level: string; row: string; number: string } }) => bs.seat)),
      totalAmount: booking.totalAmount,
      subtotalAmount: booking.subtotalAmount,
      bookingFeeAmount: booking.bookingFeeAmount,
      payAtEntry: booking.paymentMethod === 'AT_ENTRY',
      // Batch 3 item 2 - unpaid pay-at-door seats are released 30 min before the start.
      doorReleaseNote: ticketDoorReleaseNote(booking, booking.event),
      attendeeName: booking.user.displayName ?? booking.user.name ?? "Guest",
      purchasedAt: booking.createdAt,
    }

    // BUG-2612-028 - a PDF failure no longer stops the email: it goes
    // without the attachment (inline QR + My Tickets link) and is logged.
    let pdfBytes: Uint8Array | null = null
    let pdfError: string | null = null
    let qrPng: Uint8Array | null = null
    try {
      pdfBytes = await generateTicketPdf(ticketData)
    } catch (err) {
      pdfError = (err as Error).message
      console.error("[deliverTicket] PDF generation failed for", bookingId, "- emailing without attachment:", pdfError)
      qrPng = await QRCode.toBuffer(booking.id, { type: "png", width: 320, margin: 1 }).catch(() => null)
    }

    let sent = false
    try {
      sent = true === await sendTicketEmail({
        to: booking.user.email,
        payAtEntry: ticketData.payAtEntry,
        doorReleaseNote: ticketData.doorReleaseNote ?? null,
        attendeeName: ticketData.attendeeName,
        eventTitle: ticketData.eventTitle,
        eventDateHuman: formatDateHuman(
          ticketData.eventDate,
          ticketData.eventStartTime
        ),
        venueLine: ticketData.venueName
          ? ticketData.venueCity
            ? `${ticketData.venueName}, ${ticketData.venueCity}`
            : ticketData.venueName
          : null,
        seatsSummary:
          Object.entries(ticketData.seats)
            .filter(([, q]) => Number(q) > 0)
            .map(([s, q]) => `${s} × ${q}`)
            .join(", ") || "General admission",
        totalAmount: ticketData.totalAmount,
        subtotalAmount: ticketData.subtotalAmount,
        bookingFeeAmount: ticketData.bookingFeeAmount,
        bookingId: ticketData.bookingId,
        ticketCode: ticketData.ticketCode,
        ticketPdf: pdfBytes,
        ticketQrPng: qrPng,
        ticketsUrl: `${process.env.NEXT_PUBLIC_APP_URL || "https://aforaudience.com"}/tickets/`,
      })
    } catch (err) {
      await recordResult(bookingId, deliveryResult({ sent: false, pdfError, sendError: (err as Error).message }))
      return
    }
    await recordResult(bookingId, deliveryResult({ sent, pdfError }))
  } catch (err) {
    // Absolute last-resort — never propagate to caller.
    console.error("[deliverTicket] Unexpected error for", bookingId, err)
    try {
      await recordFailure(
        bookingId,
        `Unexpected error: ${(err as Error).message}`
      )
    } catch {
      /* nothing left to try */
    }
  }
}

// Called after a failed delivery attempt. BUG-2612-028: deliveredAt
// stays null (it means "the email went"); the reason replaces the
// SENDING claim, so the admin "Delivery failed" filter lists it and a
// later attempt (webhook retry, admin redeliver) may try again.
async function recordFailure(bookingId: string, reason: string): Promise<void> {
  console.error("[deliverTicket] Failure for", bookingId, "→", reason)
  await prisma.booking
    .update({
      where: { id: bookingId },
      data: { deliveredAt: null, deliveryError: reason.slice(0, 500) },
    })
    .catch(() => {
      /* nothing left to try */
    })
}

async function recordResult(bookingId: string, data: { deliveredAt: Date | null; deliveryError: string | null }): Promise<void> {
  if (!data.deliveredAt) console.error("[deliverTicket] Not delivered", bookingId, "→", data.deliveryError)
  else if (data.deliveryError) console.warn("[deliverTicket] Delivered with note", bookingId, "→", data.deliveryError)
  await prisma.booking
    .update({ where: { id: bookingId }, data })
    .catch(() => {
      /* nothing left to try */
    })
}

function formatDateHuman(d: Date, startTime: string): string {
  return `${formatDate(d, 'longWithYear')} at ${formatClock(startTime)}`
}

/**
 * Sales milestone push for the Organiser: first sale / 50% / sold out.
 * "Sold" is the sum of seats across CONFIRMED bookings, same computation
 * as the sales dashboard (src/app/api/events/[id]/sales/route.ts) - NOT
 * Event.availableSeats, which is never actually decremented anywhere in
 * this codebase.
 *
 * Deterministic without needing new schema state: compute the total sold
 * INCLUDING this booking (newSold), subtract this booking's own seat
 * count to get what it was BEFORE (previousSold), then check which
 * threshold newSold crossed that previousSold hadn't already crossed.
 * Only the highest one fires, so a bulk booking that jumps straight to
 * sold-out doesn't also fire "first sale".
 */
async function notifySalesMilestone(
  eventId: string,
  organiserUserId: string,
  totalSeats: number,
  thisBookingSeats: Record<string, number>,
  facts: BookingFacts
): Promise<void> {
  const confirmedBookings = await prisma.booking.findMany({
    where: { eventId, status: "CONFIRMED" },
    select: { seats: true },
  })
  const newSold = confirmedBookings.reduce((sum, b) => {
    const seats = (b.seats as Record<string, number>) || {}
    return sum + Object.values(seats).reduce((s, qty) => s + Number(qty), 0)
  }, 0)
  const thisCount = Object.values(thisBookingSeats || {}).reduce((s, qty) => s + Number(qty), 0)
  const previousSold = newSold - thisCount

  const half = totalSeats / 2

  // B6 item 8 - a push for every sale; a crossed milestone only sets its title.
  let kind: SalesMilestone | null = null
  if (totalSeats > 0 && previousSold < totalSeats && newSold >= totalSeats) kind = "soldOut"
  else if (totalSeats > 0 && previousSold < half && newSold >= half) kind = "half"
  else if (previousSold === 0 && newSold > 0) kind = "first"
  await sendPushToUser(organiserUserId, buildTicketSalePush(kind, facts, eventId))
}
