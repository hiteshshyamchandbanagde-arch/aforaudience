// The one 7-day refund rule (owner, 24 Dec 2026). Replaces the 14/7-day
// ticket tiers with 50% and the 15-day "as agreed" term for direct pay.
//
//   The one who RECEIVED the money cancels   -> full, any time
//   The one who PAID cancels, 7+ days before -> full
//   The one who PAID cancels, under 7 days   -> none
//
// Same for tickets, venue hire, artist fees and buy-ins; same for online,
// UPI and cash. Days = India calendar date of the show minus India calendar
// date of the cancel (exactly 7 = full, whatever the clock time).
//
// Pure (no server imports): safe in Client Components and tsx tests.
import { formatDate, istDayKey } from './format-date'

export const REFUND_FULL_MIN_DAYS = 7

/** DUE money is owed back 7 days after the cancellation (item 5). */
export const REFUND_DUE_AFTER_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

export type CancelSide = 'PAYER' | 'RECEIVER'
export type RefundOutcome = 'FULL' | 'NONE'

function dayNumber(value: Date | string | number): number {
  // "YYYY-MM-DD" of the India calendar day, read as a UTC date so the
  // difference is a whole number of days in any machine time zone.
  return Date.parse(`${istDayKey(value)}T00:00:00Z`) / DAY_MS
}

/** India calendar date of `showDate` minus India calendar date of `now`. */
export function istDaysBefore(showDate: Date | string | number, now: Date | string | number = new Date()): number {
  return Math.round(dayNumber(showDate) - dayNumber(now))
}

/** True when the payer cancelling at `now` still gets everything back. */
export function payerGetsFullRefund(showDate: Date | string | number, now: Date | string | number = new Date()): boolean {
  return istDaysBefore(showDate, now) >= REFUND_FULL_MIN_DAYS
}

export function refundOutcome(input: {
  cancelledBySide: CancelSide
  showDate: Date | string | number
  now?: Date | string | number
}): RefundOutcome {
  if (input.cancelledBySide === 'RECEIVER') return 'FULL'
  return payerGetsFullRefund(input.showDate, input.now ?? new Date()) ? 'FULL' : 'NONE'
}

/**
 * The last India calendar day a payer can cancel and get a full refund,
 * as "YYYY-MM-DD" (the show day minus 7). For display ("by 17 January").
 */
export function lastFullRefundDay(showDate: Date | string | number): string {
  const d = new Date((dayNumber(showDate) - REFUND_FULL_MIN_DAYS) * DAY_MS)
  return d.toISOString().slice(0, 10)
}

/** The India calendar day DUE money is to be paid back by ("YYYY-MM-DD"). */
export function refundDueByDay(cancelledAt: Date | string | number): string {
  const d = new Date((dayNumber(cancelledAt) + REFUND_DUE_AFTER_DAYS) * DAY_MS)
  return d.toISOString().slice(0, 10)
}

/** A "YYYY-MM-DD" day key as a Date at India noon (safe to format in any zone). */
export function dayKeyToDate(key: string): Date {
  return new Date(`${key}T12:00:00+05:30`)
}

/**
 * Item 6 - the cancel popup sends the refund it showed (`expectedRefund`,
 * rupees). When the server's answer at the time of the cancel differs
 * (midnight passed while the popup was open), it answers 409 with this
 * reason and the new amount, and nothing is cancelled.
 */
export const REFUND_CHANGED_REASON = 'REFUND_CHANGED'
export const REFUND_CHANGED_ERROR = 'The refund changed since you opened this. Check the new amount and confirm again.'

/** True when the popup showed a refund and the server's answer now differs (to the paisa). */
export function refundAnswerChanged(expected: unknown, actual: number): boolean {
  if (typeof expected !== 'number' || !Number.isFinite(expected)) return false
  return Math.round(expected * 100) !== Math.round(actual * 100)
}

/** The pay-back day for DUE money, formatted ("3 Jan 2027"), for pushes and cards. */
export function refundDueByLabel(cancelledAt: Date | string | number, locale: string | null = 'en'): string {
  return formatDate(dayKeyToDate(refundDueByDay(cancelledAt)), 'medium', locale)
}

/** The last full-refund day, formatted, for the pay lines and popups. */
export function lastFullRefundLabel(showDate: Date | string | number, locale: string | null = 'en'): string {
  return formatDate(dayKeyToDate(lastFullRefundDay(showDate)), 'medium', locale)
}

/**
 * Item 6 for cash / UPI / online venue and artist cancels: the popup sends
 * `expectedOutcome` ('DUE' | 'NO_REFUND' | null). True when it was sent and
 * differs from the server's answer now. Not sent -> never blocks.
 */
export function outcomeChanged(body: unknown, actual: 'DUE' | 'NO_REFUND' | null): boolean {
  if (!body || typeof body !== 'object' || !('expectedOutcome' in body)) return false
  const expected = (body as { expectedOutcome?: unknown }).expectedOutcome ?? null
  return expected !== actual
}
