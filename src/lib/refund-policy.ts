// Audience ticket cancellation - graduated refund tiers (design.md
// "Refund policy", session 47, 29 Jul - the four-actor framework's
// audience half; Venue/Organiser/Artist tiers are a separate, larger
// build, not touched here).
//
//   >=14 days before show: full amount minus booking fee and taxes
//   7-14 days before show: 50% of (amount paid minus booking fee)
//   <7 days before show:   no refund
//
// DECIDED (Hitesh, 23 Dec 2026, B4): when the TICKET HOLDER cancels, the
// platform (booking) fee is never refunded, in any tier - so the 50% tier
// is half of the ticket part, not half of totalAmount. In every other case
// (organiser, venue or the system cancels) the refund is full, fee included
// - that path does not use this module (organiserCancelRefundPaise etc.).
//
// Tax deduction is a placeholder (0) behind the same §9.0 CA-consultation
// gate as everywhere else this pattern appears - the mechanism is real,
// the number isn't decided yet.
//
// BUG-2609-086 - one module for both sides: PATCH /api/bookings/[id]
// refunds with it, and GET /api/bookings/[id] returns its preview so the
// My Tickets confirm sheet shows the exact numbers the refund will use
// (it used to keep a hand-synced copy in the page).
export const TAX_DEDUCTION_PLACEHOLDER = 0

const MS_PER_DAY = 24 * 60 * 60 * 1000

// Day thresholds, exported so /refund-policy (and its e2e spec) state the
// same tiers the refund API applies.
export const REFUND_FULL_MIN_DAYS = 14
export const REFUND_HALF_MIN_DAYS = 7

// BUG-2612-053 - 'atEntry': a pay-at-entry reservation. Nothing was paid on
// AFA (the money was due at the venue), so nothing is refunded - even when
// totalAmount carries the ticket price the person would have paid at the door.
export type RefundTier = 'past' | 'free' | 'atEntry' | '14plus' | '50pct' | 'under7'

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

// Combines Event.date + startTime into a real instant - same pattern
// already used in POST /api/events (backdated-event validation) and
// POST /api/performances/[id]/cancel (artist 24h cutoff).
export function eventStartInstant(date: Date | string, startTime: string): Date {
  const [h, m] = startTime.split(':').map(Number)
  const start = new Date(date)
  start.setHours(h, m, 0, 0)
  return start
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
  if (daysBefore >= REFUND_FULL_MIN_DAYS) {
    const refund = Math.max(0, paid - bookingFee - TAX_DEDUCTION_PLACEHOLDER)
    return { ...base, tier: '14plus', refund, feeWithheld: bookingFee > 0 }
  }
  if (daysBefore >= REFUND_HALF_MIN_DAYS) {
    // B4 (23 Dec 2026) - half of the ticket part; the fee is kept.
    const refund = Math.round(Math.max(0, paid - bookingFee - TAX_DEDUCTION_PLACEHOLDER) * 50) / 100
    return { ...base, tier: '50pct', refund, feeWithheld: bookingFee > 0 }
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
