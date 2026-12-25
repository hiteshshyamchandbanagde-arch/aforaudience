// Audience ticket cancellation - the one 7-day refund rule (owner,
// 24 Dec 2026, src/lib/refund-rule.ts). It replaced the 14/7-day tiers
// with a 50% middle tier.
//
//   7 or more India calendar days before the show: full amount minus the
//     booking fee and taxes (the ticket holder is the one who paid)
//   fewer than 7: no refund
//
// DECIDED (Hitesh, 23 Dec 2026, B4): when the TICKET HOLDER cancels, the
// platform (booking) fee is never refunded. In every other case
// (organiser, venue or the system cancels) the refund is full, fee included
// - that path does not use this module (organiserCancelRefundPaise etc.).
//
// Tax deduction is a placeholder (0) behind the same §9.0 CA-consultation
// gate as everywhere else this pattern appears - the mechanism is real,
// the number isn't decided yet.
//
// BUG-2609-086 - one module for both sides: PATCH /api/bookings/[id]
// refunds with it, and GET /api/bookings/[id] returns its preview so the
// My Tickets confirm sheet shows the exact numbers the refund will use.
import { istInstant } from './event-instant'
import { REFUND_FULL_MIN_DAYS, refundOutcome } from './refund-rule'

export const TAX_DEDUCTION_PLACEHOLDER = 0

const MS_PER_DAY = 24 * 60 * 60 * 1000

// Re-exported so /refund-policy (and its e2e spec) state the same day the
// refund API applies.
export { REFUND_FULL_MIN_DAYS }

// BUG-2612-053 - 'atEntry': a pay-at-entry reservation. Nothing was paid on
// AFA (the money was due at the venue), so nothing is refunded - even when
// totalAmount carries the ticket price the person would have paid at the door.
export type RefundTier = 'past' | 'free' | 'atEntry' | 'full' | 'under7'

export type RefundPreview = {
  tier: RefundTier
  /** What the person paid, booking fee included. */
  paid: number
  /** What the refund API will send back. */
  refund: number
  /** The booking fee inside `paid`. */
  bookingFee: number
  /** True when the tier keeps the booking fee back (any refunding tier with a fee - B4). */
  feeWithheld: boolean
}

// Combines Event.date + startTime into a real instant, read in India time
// (FIX-1, 24 Dec 2026: it used setHours, the machine's zone - 5.5 h late on
// Vercel). The shared helper is lib/event-instant.ts.
export function eventStartInstant(date: Date | string, startTime: string): Date {
  return istInstant(date, startTime)
}

export function computeRefund(
  booking: { totalAmount: number; bookingFeeAmount: number; paymentMethod?: string | null },
  eventStart: Date,
  now: Date,
): RefundPreview {
  const atEntry = booking.paymentMethod === 'AT_ENTRY'
  const paid = atEntry ? 0 : booking.totalAmount
  const bookingFee = atEntry ? 0 : booking.bookingFeeAmount
  const base = { paid, bookingFee, feeWithheld: false }
  const daysBefore = (eventStart.getTime() - now.getTime()) / MS_PER_DAY
  if (daysBefore <= 0) return { ...base, tier: 'past', refund: 0 }
  if (atEntry) return { ...base, tier: 'atEntry', refund: 0 }
  if (paid <= 0) return { ...base, tier: 'free', refund: 0 }
  if (refundOutcome({ cancelledBySide: 'PAYER', showDate: eventStart, now }) === 'FULL') {
    const refund = Math.max(0, paid - bookingFee - TAX_DEDUCTION_PLACEHOLDER)
    return { ...base, tier: 'full', refund, feeWithheld: bookingFee > 0 }
  }
  return { ...base, tier: 'under7', refund: 0 }
}

// BUG-2612-053 - which body the My Tickets cancel sheet shows. Only a real
// online payment gets the Paid / Refund lines; a pay-at-entry or free
// ticket says nothing was paid and the seats are released.
export type CancelSheetCopy = 'atEntry' | 'free' | 'refund'

export function cancelSheetCopy(p: Pick<RefundPreview, 'tier' | 'paid'>): CancelSheetCopy {
  if (p.tier === 'atEntry') return 'atEntry'
  if (p.tier === 'free' || p.paid <= 0) return 'free'
  return 'refund'
}

// FIX-1 (21 Dec 2026) - the lines the cancel sheet shows, in order. A FREE
// (₹0) ticket keeps its Paid line reading "Free" above the nothing-to-refund
// sentence (no Refund line); a PAY_AT_ENTRY ticket shows only the
// "You haven't paid anything" sentence; a paid ticket shows Paid / Refund
// (and the withheld fee when its tier keeps it).
export type CancelSheetLine = 'paid' | 'refund' | 'fee' | 'nothing-paid'

export function cancelSheetLines(p: Pick<RefundPreview, 'tier' | 'paid' | 'feeWithheld'>): CancelSheetLine[] {
  const copy = cancelSheetCopy(p)
  if (copy === 'atEntry') return ['nothing-paid']
  if (copy === 'free') return ['paid', 'nothing-paid']
  return p.feeWithheld ? ['paid', 'refund', 'fee'] : ['paid', 'refund']
}

// B4 (23 Dec 2026) - a ticket already checked in at the door can't be
// cancelled by the buyer: PATCH /api/bookings/[id] answers 409 with this
// message and My Tickets shows no Cancel button. Attendance ATTENDED counts
// too (the organiser's manual "attended" mark).
export const CHECKED_IN_CANCEL_ERROR = 'This ticket has already been checked in.'

export function isCheckedIn(b: { checkedInAt?: Date | string | null; attendance?: string | null }): boolean {
  return !!b.checkedInAt || b.attendance === 'ATTENDED'
}
