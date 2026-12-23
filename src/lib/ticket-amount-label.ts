// BUG-2612-008 - one rule for the amount on a ticket (PDF and email).
// A pay-at-entry booking has not been paid yet, so it must never say
// "AMOUNT PAID": it says what is due at the door and who to pay.
import { dueAtEntryAmount } from './pay-at-entry'

export type TicketAmountInput = {
  totalAmount: number
  subtotalAmount: number
  bookingFeeAmount: number
  payAtEntry?: boolean
}

export type TicketAmountRow = { label: string; value: string }

// B6 item 11 (23 Dec phone test) - ₹, not "INR"; the PDF's Noto Sans
// has the rupee glyph (U+20B9), the email is HTML.
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`

export const PAY_AT_ENTRY_NOTE = 'pay the organiser (cash/UPI)'

/**
 * The amount rows for a ticket, in print order. Pay-at-entry with an amount
 * above 0 → one DUE AT ENTRY row; a booking fee → TICKET / AFORAUDIENCE FEE /
 * TOTAL PAID; otherwise one AMOUNT PAID row ("Free entry" when 0).
 */
export function ticketAmountRows(t: TicketAmountInput): TicketAmountRow[] {
  const due = t.payAtEntry ? dueAtEntryAmount('AT_ENTRY', t.totalAmount) : null
  if (due !== null) {
    return [{ label: 'DUE AT ENTRY', value: `${inr(due)} · ${PAY_AT_ENTRY_NOTE}` }]
  }
  if (t.bookingFeeAmount > 0) {
    return [
      { label: 'TICKET', value: inr(t.subtotalAmount) },
      // B6 item 7 - the fee is called the AforAudience fee everywhere.
      { label: 'AFORAUDIENCE FEE', value: inr(t.bookingFeeAmount) },
      { label: 'TOTAL PAID', value: inr(t.totalAmount) },
    ]
  }
  return [{ label: 'AMOUNT PAID', value: t.totalAmount > 0 ? inr(t.totalAmount) : 'Free entry' }]
}

/** The headline amount row (the first one). */
export function ticketAmountLabel(t: TicketAmountInput): TicketAmountRow {
  return ticketAmountRows(t)[0]
}
