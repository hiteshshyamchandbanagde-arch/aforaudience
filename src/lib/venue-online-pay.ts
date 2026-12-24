// R3 / GEN-2612-024 (Hitesh, 22 Dec 2026) - venue bookings "Pay online"
// into the venue owner's OWN connected Razorpay account (OAuth, R1). Pure
// rules only (no prisma, no node:crypto) so they are self-tested in
// scripts/venue-online-pay.test.ts; the DB side is venue-online-pay.server.ts.
//
// - Shown only with FLAG_RAZORPAY_CONNECT ON, the owner CONNECTED, and the
//   booking accepted and waiting for payment (AWAITING_PAYMENT, before the
//   owner-set deadline, GEN-2612-023). Otherwise today's direct flow only.
// - Amount = the booking's stored total (VenueBooking.amount, the snapshot
//   from BUG-2612-047), in paise. No AforAudience fee on venue payments.
// - A verified capture ends where the owner's "Confirm payment received"
//   ends: status CONFIRMED + directPayStatus CONFIRMED.
// - Any cancel of an online-paid booking refunds it in full from the
//   owner's account (one 7-day rule, 24 Dec 2026: owner cancels = full; organiser
//   cancels = full at 7+ India days, none under 7). Idempotent via onlineRefundStatus.
import { refundOutcome, type CancelSide } from './refund-rule'
import { formatINR } from '@/lib/money-display'

/** Razorpay's minimum order is ₹1 (100 paise). */
export const MIN_ORDER_PAISE = 100

export type OwnerConnection = { status: string; razorpayAccountId: string; publicToken: string | null } | null

export type VenueOnlineState = {
  status: string
  directPayStatus: string | null
  expiresAt: Date | string | null
  amount: number
  onlinePaidAt?: Date | string | null
}

/** The booking's stored total (rupees) as integer paise; 0 for anything unusable. */
export function venueAmountPaise(amount: number | null | undefined): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return 0
  return Math.round(amount * 100)
}

export type PayOnlineDecision =
  | { ok: true; amountPaise: number }
  | { ok: false; reason: 'flag_off' | 'not_connected' | 'not_awaiting' | 'expired' | 'already_paid' | 'bad_amount' }

/**
 * May the organiser pay this venue booking online right now? Flag ×
 * owner connection × booking state. Order of checks = order of reasons.
 */
export function payOnlineDecision(p: {
  flagOn: boolean
  connection: OwnerConnection
  booking: VenueOnlineState
  now?: number
}): PayOnlineDecision {
  if (!p.flagOn) return { ok: false, reason: 'flag_off' }
  const c = p.connection
  if (!c || c.status !== 'CONNECTED' || !c.publicToken || !c.razorpayAccountId) return { ok: false, reason: 'not_connected' }
  const b = p.booking
  if (b.onlinePaidAt) return { ok: false, reason: 'already_paid' }
  if (b.status === 'CANCELLED' || b.status === 'REFUNDED' || b.directPayStatus !== 'AWAITING_PAYMENT') return { ok: false, reason: 'not_awaiting' }
  const now = p.now ?? Date.now()
  if (b.expiresAt && now > new Date(b.expiresAt).getTime()) return { ok: false, reason: 'expired' }
  const amountPaise = venueAmountPaise(b.amount)
  if (amountPaise < MIN_ORDER_PAISE) return { ok: false, reason: 'bad_amount' }
  return { ok: true, amountPaise }
}

export type VenueOrderBody = { amount: number; currency: 'INR'; receipt: string; notes: Record<string, string> }

/** Order body on the owner's account. No transfers: no AforAudience fee. */
export function buildVenueOrderBody(p: { venueBookingId: string; amountPaise: number; eventId?: string | null }): VenueOrderBody {
  return {
    amount: p.amountPaise,
    currency: 'INR',
    receipt: `vb_${p.venueBookingId}`.slice(0, 40),
    notes: {
      kind: 'venue_hire',
      venueBookingId: p.venueBookingId,
      ...(p.eventId ? { eventId: p.eventId.slice(0, 40) } : {}),
    },
  }
}

/**
 * The venue booking a partner-webhook event is about (notes.venueBookingId
 * on the payment, or on the refund / its payment), else null - null means
 * "not a venue payment", so the ticket path handles it as before.
 */
export function venueBookingIdFromWebhook(evt: any): string | null {
  const pick = (n: any) => (n && typeof n.venueBookingId === 'string' && n.venueBookingId ? n.venueBookingId : null)
  const pay = evt?.payload?.payment?.entity
  const ref = evt?.payload?.refund?.entity
  return pick(pay?.notes) ?? pick(ref?.notes) ?? null
}

/**
 * A webhook belongs to this venue booking only when the account matches the
 * booking's stored owner account (when both known) and the order matches
 * (when the event carries one). Stops one owner's webhook touching another's booking.
 */
export function venueWebhookMatches(
  action: { accountId: string | null; orderId?: string | null; paymentId?: string | null; kind: string },
  booking: { onlineAccountId: string | null; onlineOrderId: string | null; onlinePaymentId?: string | null },
): boolean {
  if (!booking.onlineOrderId) return false
  if (action.accountId && booking.onlineAccountId && action.accountId !== booking.onlineAccountId) return false
  if (action.orderId && action.orderId !== booking.onlineOrderId) return false
  if ((action.kind === 'refunded' || action.kind === 'refund_failed') && booking.onlinePaymentId && action.paymentId && action.paymentId !== booking.onlinePaymentId) return false
  return true
}

export type CaptureOutcome = 'confirm' | 'already' | 'refund' | 'mismatch'

/**
 * What a verified capture does to the booking:
 *  - waiting (AWAITING_PAYMENT / PAID_MARKED) -> 'confirm'
 *  - already CONFIRMED by this same payment -> 'already' (replay; no-op)
 *  - already CONFIRMED some other way, or cancelled / expired -> 'refund'
 *    (money landed on a booking that no longer wants it: give it back)
 *  - amount differs from the order -> 'mismatch' (left for a human)
 */
export function captureOutcome(
  booking: { directPayStatus: string | null; onlinePaymentId?: string | null; onlineAmountPaise?: number | null },
  capture: { paymentId: string; amount: number },
): CaptureOutcome {
  if (booking.onlineAmountPaise != null && capture.amount !== booking.onlineAmountPaise) return 'mismatch'
  if (booking.onlinePaymentId && booking.onlinePaymentId === capture.paymentId) return 'already'
  if (booking.directPayStatus === 'AWAITING_PAYMENT' || booking.directPayStatus === 'PAID_MARKED') return 'confirm'
  return 'refund'
}

export type RefundTrigger = 'event_cancelled' | 'organiser_cancelled' | 'owner_cancelled' | 'captured_after_cancel' | 'slot_conflict'

export type RefundDecision =
  | { refund: true; amountPaise: number }
  | { refund: false; reason: 'not_paid_online' | 'already_refunding' | 'no_refund_by_rule' }

/**
 * Who paid, per trigger: the organiser paid the venue, so an organiser
 * cancel (the booking or the whole event, including the automatic
 * venue-lost cancel) is the PAYER cancelling; the owner cancelling is the
 * RECEIVER. Money captured after a cancel or for a taken slot always goes
 * back in full.
 */
export function venueRefundSide(trigger: RefundTrigger): CancelSide | 'ALWAYS_FULL' {
  if (trigger === 'organiser_cancelled' || trigger === 'event_cancelled') return 'PAYER'
  if (trigger === 'owner_cancelled') return 'RECEIVER'
  return 'ALWAYS_FULL'
}

/**
 * Refund decision table (one 7-day rule, owner 24 Dec 2026 - it replaced
 * "full whoever cancels"):
 *   owner cancels                            -> full
 *   organiser cancels booking / whole event  -> full at 7+ India days, none under 7
 *   captured_after_cancel / slot_conflict    -> full
 * Not paid online -> nothing (the direct-pay refund line handles it). A
 * refund already PENDING / PROCESSED -> nothing (idempotent).
 */
export function venueRefundDecision(
  b: { onlinePaymentId: string | null; onlineAmountPaise: number | null; onlineRefundStatus: string | null },
  trigger: RefundTrigger,
  when: { showDate: Date | string | number; now?: Date | string | number },
): RefundDecision {
  if (!b.onlinePaymentId || !b.onlineAmountPaise || b.onlineAmountPaise <= 0) return { refund: false, reason: 'not_paid_online' }
  if (b.onlineRefundStatus) return { refund: false, reason: 'already_refunding' }
  const side = venueRefundSide(trigger)
  if (side !== 'ALWAYS_FULL' && refundOutcome({ cancelledBySide: side, showDate: when.showDate, now: when.now }) === 'NONE') {
    return { refund: false, reason: 'no_refund_by_rule' }
  }
  return { refund: true, amountPaise: b.onlineAmountPaise }
}

/** A booking the organiser paid online (captured and recorded). */
export function isPaidOnline(b: { onlinePaidAt?: Date | string | null; onlinePaymentId?: string | null }): boolean {
  return Boolean(b.onlinePaidAt && b.onlinePaymentId)
}

type PushCopy = { title: string; body: string }

/** GEN-2612-020 wording: name, venue, ₹ amount. To the organiser. */
export function paidOnlineOrganiserPush(venueName: string, amount: number): PushCopy {
  return { title: 'Venue booking confirmed!', body: `You paid ${formatINR(amount)} online for ${venueName}. Your booking is confirmed.` }
}

/** To the venue owner. */
export function paidOnlineOwnerPush(organiserName: string, venueName: string, amount: number): PushCopy {
  return { title: 'Venue booking paid online', body: `${organiserName} paid ${formatINR(amount)} online for ${venueName}. The booking is confirmed.` }
}

/** Refund started (to both sides). */
export function venueRefundPush(venueName: string, amountPaise: number): PushCopy {
  return { title: 'Venue refund started', body: `${formatINR(amountPaise / 100)} paid online for ${venueName} is being refunded in full.` }
}
