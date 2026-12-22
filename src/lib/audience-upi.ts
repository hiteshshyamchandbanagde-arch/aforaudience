// GEN-2612-022 (Hitesh, 22 Dec 2026) - audience tickets paid by UPI straight
// to the organiser ("Pay by UPI (you confirm)"). AforAudience never holds the
// money. Same shape as the venue direct-pay flow (src/lib/venue-direct-pay.ts):
//   book -> seat held 30 min (AWAITING_PAYMENT) -> audience pays by UPI and
//   taps "I've paid" with the 12-digit UTR (PAID_MARKED, held until the event)
//   -> organiser confirms receipt (CONFIRMED, ticket issued) or says "Not
//   received" (CANCELLED, seats released).
// Behind the AUDIENCE_UPI flag (src/lib/feature-flags.ts), default OFF.
//
// Storage (no new table): Event.paymentMode = UPI_DIRECT;
// Booking.paymentMethod = DIRECT, status PENDING while waiting, expiresAt =
// the hold (30 min, then the event end once paid-marked), upiPaidMarkedAt,
// upiUtr, upiConfirmedAt.
//
// Pure helpers only (no Prisma import) so self-tests and client components
// can use them.

import { parseUpiId } from './venue-direct-pay'

export { parseUpiId }

export type AudienceUpiState = 'AWAITING_PAYMENT' | 'PAID_MARKED' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED'
export type AudienceUpiSide = 'AUDIENCE' | 'ORGANISER'
export type AudienceUpiAction = 'markPaid' | 'confirmReceived' | 'notReceived'
type Fail = { ok: false; status: 400 | 403; error: string }

export const AUDIENCE_UPI_MODE = 'UPI_DIRECT'
export const AUDIENCE_UPI_HOLD_MINUTES = 30
export const AUDIENCE_UPI_HOLD_MS = AUDIENCE_UPI_HOLD_MINUTES * 60 * 1000
export const UTR_LENGTH = 12

export const AUDIENCE_UPI_NO_COLLECT_NOTE =
  'You pay the organiser directly by UPI. AforAudience never holds this money.'

/**
 * Can an organiser pick "Pay by UPI (you confirm)"? Only with the flag ON
 * and a valid UPI ID saved on their organiser profile.
 *   hidden      - flag OFF: the mode is never shown
 *   needsUpiId  - flag ON, no valid UPI ID: shown disabled with a link to add it
 *   selectable  - flag ON and a UPI ID saved
 */
export function audienceUpiModeAvailability(
  flagOn: boolean,
  organiserUpiId: string | null | undefined
): 'hidden' | 'needsUpiId' | 'selectable' {
  if (!flagOn) return 'hidden'
  const parsed = parseUpiId(organiserUpiId)
  return parsed.ok && parsed.value ? 'selectable' : 'needsUpiId'
}

/** 12-digit UPI transaction reference (spaces ignored). */
export function parseUtr(v: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof v !== 'string') return { ok: false, error: 'Enter the 12-digit UPI reference (UTR).' }
  const t = v.replace(/\s+/g, '')
  if (!/^\d{12}$/.test(t)) return { ok: false, error: 'Enter the 12-digit UPI reference (UTR).' }
  return { ok: true, value: t }
}

/** Expiry for a fresh booking: 30 minutes to pay and tap "I've paid". */
export function audienceUpiHoldExpiresAt(now: number = Date.now()): Date {
  return new Date(now + AUDIENCE_UPI_HOLD_MS)
}

/**
 * Expiry once the audience has tapped "I've paid": never before the event.
 * Held until the event ends (eventEnd), so the seats stay taken while the
 * organiser checks their UPI app.
 */
export function audienceUpiPaidExpiresAt(eventEnd: Date | string | number): Date {
  return new Date(new Date(eventEnd).getTime())
}

type BookingLike = {
  status: string
  paymentMethod?: string | null
  expiresAt?: Date | string | null
  upiPaidMarkedAt?: Date | string | null
  upiConfirmedAt?: Date | string | null
}

/** True for a booking that belongs to the audience UPI flow. */
export function isAudienceUpiBooking(b: { paymentMethod?: string | null }): boolean {
  return b.paymentMethod === 'DIRECT'
}

/**
 * Where a UPI booking is now. An unpaid booking past its 30-min hold is
 * EXPIRED (seats released); a paid-marked one is never expired by this
 * helper - it waits for the organiser.
 */
export function audienceUpiState(b: BookingLike, now: number = Date.now()): AudienceUpiState {
  if (b.status === 'CONFIRMED' || b.upiConfirmedAt) return 'CONFIRMED'
  if (b.status === 'CANCELLED' || b.status === 'REFUNDED') return 'CANCELLED'
  if (b.upiPaidMarkedAt) return 'PAID_MARKED'
  if (b.expiresAt && now > new Date(b.expiresAt).getTime()) return 'EXPIRED'
  return 'AWAITING_PAYMENT'
}

/** Expiry helper: should an unpaid, unconfirmed booking release its seats now? */
export function isAudienceUpiHoldExpired(b: BookingLike, now: number = Date.now()): boolean {
  return audienceUpiState(b, now) === 'EXPIRED'
}

/**
 * The state machine:
 *   markPaid        AUDIENCE   AWAITING_PAYMENT -> PAID_MARKED
 *   confirmReceived ORGANISER  AWAITING_PAYMENT | PAID_MARKED -> CONFIRMED
 *   notReceived     ORGANISER  PAID_MARKED -> CANCELLED (seats released)
 */
export function audienceUpiTransition(
  current: AudienceUpiState,
  action: AudienceUpiAction,
  side: AudienceUpiSide
): { ok: true; next: AudienceUpiState } | Fail {
  if (action === 'markPaid') {
    if (side !== 'AUDIENCE') return { ok: false, status: 403, error: 'Only the ticket holder can mark this as paid.' }
    if (current === 'EXPIRED') return { ok: false, status: 400, error: 'This booking expired. Book again to pay.' }
    if (current !== 'AWAITING_PAYMENT') return { ok: false, status: 400, error: 'This booking is no longer waiting for payment.' }
    return { ok: true, next: 'PAID_MARKED' }
  }
  if (action === 'confirmReceived' || action === 'notReceived') {
    if (side !== 'ORGANISER') return { ok: false, status: 403, error: 'Only the organiser can do this.' }
    if (action === 'confirmReceived') {
      if (current !== 'AWAITING_PAYMENT' && current !== 'PAID_MARKED') {
        return { ok: false, status: 400, error: 'This booking is no longer waiting for confirmation.' }
      }
      return { ok: true, next: 'CONFIRMED' }
    }
    if (current !== 'PAID_MARKED') return { ok: false, status: 400, error: 'This booking is not waiting for confirmation.' }
    return { ok: true, next: 'CANCELLED' }
  }
  return { ok: false, status: 400, error: 'Invalid action' }
}

/** Check-in: a UPI ticket the organiser has not confirmed can't be checked in. */
export function audienceUpiCheckInBlock(b: BookingLike): string | null {
  if (!isAudienceUpiBooking(b)) return null
  const s = audienceUpiState(b)
  if (s === 'CONFIRMED') return null
  if (s === 'PAID_MARKED' || s === 'AWAITING_PAYMENT') {
    return 'Payment not confirmed yet. Confirm the UPI payment in Sales before checking this ticket in.'
  }
  return 'This booking was not confirmed.'
}

/** upi://pay deep link (rendered as the QR and the "Pay in your UPI app" button). */
export function upiPayUri(p: { pa: string; pn: string; am: number; tn: string }): string {
  const q = new URLSearchParams({ pa: p.pa, pn: p.pn, am: p.am.toFixed(2), cu: 'INR', tn: p.tn })
  return `upi://pay?${q.toString()}`
}

/** Last 4 of a UTR for pushes ("UTR …1234"). */
export function utrLast4(utr: string | null | undefined): string {
  return utr ? utr.slice(-4) : ''
}

/**
 * Event create/edit: handles a body asking for UPI_DIRECT; returns null for
 * any other mode (the caller then runs resolveEventPaymentMode unchanged).
 *   - flag OFF                       -> 400 "Invalid payment mode" (never
 *                                       selectable), except an event that
 *                                       is already UPI_DIRECT keeps it
 *   - flag ON, no organiser UPI ID   -> 400 (add one first)
 *   - not priced                     -> 400 (price required)
 */
export function resolveAudienceUpiMode(
  requested: unknown,
  priced: boolean,
  flagOn: boolean,
  organiserUpiId: string | null | undefined,
  currentMode?: string | null
): { ok: true; mode: 'UPI_DIRECT' } | { ok: false; status: 400; body: { error: string; code?: string } } | null {
  if (requested !== AUDIENCE_UPI_MODE) return null
  const keeping = currentMode === AUDIENCE_UPI_MODE
  if (!flagOn && !keeping) return { ok: false, status: 400, body: { error: 'Invalid payment mode' } }
  if (!priced) return { ok: false, status: 400, body: { error: 'Set a ticket price above ₹0 for a paid show.' } }
  if (audienceUpiModeAvailability(true, organiserUpiId) !== 'selectable') {
    return {
      ok: false,
      status: 400,
      body: { error: 'Add your UPI ID in your organiser profile to take payment by UPI.', code: 'UPI_ID_REQUIRED' },
    }
  }
  return { ok: true, mode: 'UPI_DIRECT' }
}

// --- pushes (English, like the other push builders) ---

function seatsWord(n: number): string {
  return `${n} ${n === 1 ? 'seat' : 'seats'}`
}

/** To the organiser when the audience taps "I've paid". */
export function buildUpiPaidMarkedPush(i: {
  name: string
  seats: number
  amount: number
  utr: string
  eventTitle: string
  eventId: string
}): { title: string; body: string; url: string } {
  return {
    title: 'UPI payment to confirm',
    body: `${i.name} paid ₹${i.amount.toLocaleString('en-IN')} for ${seatsWord(i.seats)} (${i.eventTitle.trim() || 'your event'}). UTR …${utrLast4(i.utr)}. Check your UPI app and confirm.`,
    url: `/dashboard/organiser/events/${i.eventId}/sales`,
  }
}

/** To the audience when the organiser confirms or says not received. */
export function buildUpiOutcomePush(i: {
  outcome: 'CONFIRMED' | 'CANCELLED'
  organiserName: string
  eventTitle: string
}): { title: string; body: string; url: string } {
  const title = i.eventTitle.trim() || 'your event'
  const org = i.organiserName.trim() || 'The organiser'
  if (i.outcome === 'CONFIRMED') {
    return { title: 'Payment confirmed', body: `${org} confirmed your UPI payment. Your ticket for ${title} is ready.`, url: '/tickets' }
  }
  return {
    title: 'Payment not received',
    body: `${org} did not receive your UPI payment for ${title}, so the booking was cancelled and the seats released. If you paid, contact the organiser with your UTR.`,
    url: '/tickets',
  }
}

// --- reminders (FIX-1, 22 Dec 2026) ---
// Run from the existing 15-minute cron (vercel.json, /api/cron/post-show-
// rating-prompts - the same pass that expires venue direct-pay bookings).
// No new column for "already reminded": each reminder fires only when the
// time left falls in a window exactly one cron interval wide, so one run (and
// only one) sees it. A missed run skips that reminder rather than sending it late.

export const UPI_REMINDER_CRON_MS = 15 * 60 * 1000
export const UPI_PAY_REMINDER_LEAD_MS = 15 * 60 * 1000
export const UPI_CONFIRM_REMINDER_LEAD_MS = 60 * 60 * 1000

/** lead - window < (target - now) <= lead: the one cron run that should send it. */
export function inReminderWindow(
  target: Date | string | number,
  leadMs: number,
  now: number = Date.now(),
  windowMs: number = UPI_REMINDER_CRON_MS
): boolean {
  const left = new Date(target).getTime() - now
  return left > leadMs - windowMs && left <= leadMs
}

/** Audience: held seats, "I've paid" not tapped, ~15 min left on the hold. */
export function shouldRemindAudienceToPay(b: BookingLike, now: number = Date.now()): boolean {
  if (!isAudienceUpiBooking(b) || !b.expiresAt) return false
  if (audienceUpiState(b, now) !== 'AWAITING_PAYMENT') return false
  return inReminderWindow(b.expiresAt, UPI_PAY_REMINDER_LEAD_MS, now)
}

/** True for a booking the organiser still has to confirm (audience said paid). */
export function isAwaitingOrganiserConfirm(b: BookingLike): boolean {
  return isAudienceUpiBooking(b) && audienceUpiState(b) === 'PAID_MARKED'
}

/** Organiser: payments still unconfirmed 1 h before the event starts. */
export function shouldRemindOrganiserToConfirm(
  eventStart: Date | string | number,
  awaitingCount: number,
  now: number = Date.now()
): boolean {
  return awaitingCount > 0 && inReminderWindow(eventStart, UPI_CONFIRM_REMINDER_LEAD_MS, now)
}

export function buildUpiPayReminderPush(i: { amount: number; organiserName: string; bookingId: string }): {
  title: string
  body: string
  url: string
} {
  const org = i.organiserName.trim() || 'the organiser'
  return {
    title: 'Pay to keep your seats',
    body: `Pay ₹${i.amount.toLocaleString('en-IN')} to ${org} within 15 minutes to keep your seats.`,
    url: `/tickets/upi/${i.bookingId}`,
  }
}

export function buildUpiConfirmReminderPush(i: { count: number; eventTitle: string; eventId: string }): {
  title: string
  body: string
  url: string
} {
  const title = i.eventTitle.trim() || 'your event'
  const what = i.count === 1 ? '1 UPI payment is' : `${i.count} UPI payments are`
  return {
    title: 'Confirm UPI payments before the show',
    body: `${what} still waiting for your confirmation for ${title}, which starts in 1 hour. Unconfirmed tickets can't be checked in.`,
    url: `/dashboard/organiser/events/${i.eventId}/sales`,
  }
}
