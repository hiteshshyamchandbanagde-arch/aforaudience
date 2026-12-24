// BUG-2612-021 / 025 / 026 (20 Dec 2026) - say what is true while a
// direct-pay (UPI / cash) venue booking waits for its money.
//
// Pure helpers so the copy choice is self-tested
// (scripts/direct-pay-honesty.test.ts); the pages and API routes only call them.
import { REFUND_FULL_MIN_DAYS } from './refund-rule'
import { formatINR } from './money-display'

/** The bit of an accept/reject API response the toast depends on. */
export interface AcceptResponse {
  status?: string | null
  directPayStatus?: string | null
}

export type VenueAcceptToastKey = 'confirmedToast' | 'awaitingPaymentToast' | 'cashAcceptedToast' | 'rejectedToast'

/**
 * Which toast a venue owner sees after Accept / Reject. Only a booking the
 * server really CONFIRMED says "Booking confirmed."; a direct-pay accept is
 * still waiting for the organiser's payment.
 */
export function venueAcceptToastKey(
  requested: 'CONFIRMED' | 'CANCELLED',
  cashOnly: boolean,
  res: AcceptResponse | null | undefined
): VenueAcceptToastKey {
  if (requested !== 'CONFIRMED') return 'rejectedToast'
  if (res?.status === 'CONFIRMED') return 'confirmedToast'
  if (cashOnly) return 'cashAcceptedToast'
  return 'awaitingPaymentToast'
}

/** "Accepted. Waiting for {organiser} to pay {amount}." with the amount as ₹7,500. */
export function fillAwaitingPaymentToast(template: string, organiser: string, amount: number): string {
  return template.replace('{organiser}', organiser).replace('{amount}', formatINR(amount))
}

export type DirectPayLineKey = 'venueAcceptedPay' | 'paymentMarkedWaiting'

/**
 * Organiser event page: the venue line for a direct-pay booking that is not
 * CONFIRMED yet. null = not a waiting direct-pay booking (use the normal label).
 */
export function directPayLineKey(
  vb: { status?: string | null; directPayStatus?: string | null } | null | undefined
): DirectPayLineKey | null {
  if (!vb || vb.status !== 'PENDING') return null
  if (vb.directPayStatus === 'AWAITING_PAYMENT') return 'venueAcceptedPay'
  if (vb.directPayStatus === 'PAID_MARKED') return 'paymentMarkedWaiting'
  return null
}

/** Where the organiser's "Pay now" goes: their Requests page, at that booking's payment card. */
export function payNowHref(bookingId: string): string {
  return `/dashboard/venue-requests/#booking-${bookingId}`
}

/** The DOM id of a direct-pay card (the Pay now anchor target). */
export function directPayCardId(bookingId: string): string {
  return `booking-${bookingId}`
}

/** BUG-2612-026 - "No booking requests yet" only when there are no cards of any kind. */
export function showRequestsEmpty(requestCount: number, directPayCount: number): boolean {
  return requestCount === 0 && directPayCount === 0
}

// ---- BUG-2612-025 - push / notification copy, every amount via formatINR ----

export interface PushCopy {
  title: string
  body: string
}

/**
 * GEN-2612-023 - the venue owner sets the payment deadline, so the push says
 * the real one ("by 5 Jan, 7:30 pm" IST). No deadline = the old 48 h line.
 */
export function payWindowText(deadline?: Date | null): string {
  if (!deadline || !Number.isFinite(deadline.getTime())) return 'within 48 hours'
  const when = deadline.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return `by ${when}`
}

/**
 * Venue owner accepted a fixed-rate booking on the direct-pay path (to the organiser).
 * S1 (22 Dec 2026) - `payOnline` = flag RAZORPAY_CONNECT ON and the owner's
 * Razorpay CONNECTED: the push offers "online or directly" (online first).
 * Not connected / flag off = the direct-only line, unchanged.
 */
export function venueDirectAcceptPush(venueName: string, amount: number, deadline?: Date | null, payOnline = false): PushCopy {
  return {
    title: 'Venue request accepted - pay the owner',
    body: payOnline
      ? `${venueName} accepted. Pay ${formatINR(amount)} online or directly ${payWindowText(deadline)}. If you pay directly, tap "I've paid".`
      : `${venueName} accepted. Pay ${formatINR(amount)} directly ${payWindowText(deadline)}, then tap "I've paid".`,
  }
}

/** A negotiated deal was accepted on the direct-pay path. `toOrganiser` = the organiser pays next. */
export function venueDealDirectAcceptPush(venueName: string, amount: number, toOrganiser: boolean, deadline?: Date | null): PushCopy {
  return {
    title: 'Venue deal accepted - payment next',
    body: toOrganiser
      ? `${venueName}: pay ${formatINR(amount)} directly to the owner ${payWindowText(deadline)}, then tap "I've paid".`
      : `The Organiser accepted ${formatINR(amount)} for ${venueName}. Confirm when you receive the payment.`,
  }
}

/** A negotiated deal confirmed outright (no direct payment step). */
export function venueDealConfirmedPush(venueName: string, amount: number): PushCopy {
  return {
    title: 'Venue booking confirmed!',
    body: `Your booking at ${venueName} for ${formatINR(amount)} is confirmed.`,
  }
}

/** A counter-offer in a flexible-rate negotiation. */
export function counterOfferPush(venueName: string, amount: number, comment?: string | null): PushCopy {
  return {
    title: 'New counter-offer',
    body: comment
      ? `${venueName} negotiation: counter-offer of ${formatINR(amount)} — "${comment}"`
      : `${venueName} negotiation: counter-offer of ${formatINR(amount)}.`,
  }
}

/** Organiser marked a direct venue payment as paid (to the owner). */
export function directPayPaidMarkedPush(venueName: string, amount: number): PushCopy {
  return { title: 'Organiser says they have paid', body: `Check you received ${formatINR(amount)} for ${venueName}, then confirm.` }
}

/** Owner confirmed receipt of a direct venue payment (to the organiser). */
export function directPayConfirmedPush(venueName: string, amount: number): PushCopy {
  return { title: 'Venue booking confirmed!', body: `${venueName} confirmed your payment of ${formatINR(amount)}.` }
}

/**
 * A direct-pay venue booking was cancelled (to the other side). One 7-day
 * rule (24 Dec 2026): DUE names the pay-back day (7 days after the cancel);
 * NO_REFUND says so plainly. `dueBy` is a formatted day ("3 Jan 2027").
 */
export function directPayCancelledPush(
  venueName: string,
  amount: number,
  outcome: 'DUE' | 'NO_REFUND' | null | undefined,
  dueBy?: string
): PushCopy {
  return {
    title: 'Venue booking cancelled',
    body:
      outcome === 'DUE'
        ? `The booking at ${venueName} was cancelled. The ${formatINR(amount)} advance ${dueBy ? `comes back in full. Due back by ${dueBy}` : 'is due back in full'}.`
        : outcome === 'NO_REFUND'
          ? `The booking at ${venueName} was cancelled. No refund: cancelled less than ${REFUND_FULL_MIN_DAYS} days before the date.`
          : `The booking at ${venueName} was cancelled.`,
  }
}

/**
 * Part C (23 Dec 2026) - cancel of an ONLINE-paid confirmed booking. The
 * money sits in the venue owner's Razorpay account and is refunded from
 * there in full, so never "AforAudience does not hold this money" /
 * "refunds directly" / the 15-day term (the owner would pay twice).
 *   to VENUE_OWNER: "₹X will be refunded to <organiser> from your Razorpay account."
 *   to ORGANISER:   "₹X will be refunded to you in full from <venue>'s Razorpay account."
 * Tickets sold are mentioned when there are any.
 */
export function onlineCancelRefundLine(p: { to: 'VENUE_OWNER' | 'ORGANISER'; amount: number; organiserName: string; venueName: string; refund?: boolean }): string {
  // One 7-day rule (24 Dec 2026) - the organiser cancelling under 7 days: no refund.
  if (p.refund === false) return `No refund of the ${formatINR(p.amount)}: cancelled less than ${REFUND_FULL_MIN_DAYS} days before the show.`
  return p.to === 'VENUE_OWNER'
    ? `${formatINR(p.amount)} will be refunded to ${p.organiserName} from your Razorpay account.`
    : `${formatINR(p.amount)} will be refunded to you in full from ${p.venueName}'s Razorpay account.`
}

export function ticketsSoldLine(n: number): string {
  if (!n || n <= 0) return ''
  return n === 1 ? '1 ticket is already sold for this event.' : `${n} tickets are already sold for this event.`
}

export function directPayCancelledOnlinePush(p: {
  to: 'VENUE_OWNER' | 'ORGANISER'
  venueName: string
  amount: number
  organiserName: string
  eventTitle?: string | null
  ticketsSold?: number
  refund?: boolean
}): PushCopy {
  const what = p.eventTitle ? `The venue booking for ${p.eventTitle} at ${p.venueName}` : `The booking at ${p.venueName}`
  const sold = ticketsSoldLine(p.ticketsSold ?? 0)
  return {
    title: p.eventTitle ? `Venue booking cancelled: ${p.eventTitle}` : 'Venue booking cancelled',
    body: [`${what} was cancelled.`, onlineCancelRefundLine(p), sold].filter(Boolean).join(' '),
  }
}
