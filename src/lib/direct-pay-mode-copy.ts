// BUG-2612-036 - which payment copy a direct-pay venue booking shows.
//
// A venue with no UPI ID on file is cash-only. Before, both sides still saw
// UPI wording: the organiser "Pay ... directly by UPI or cash" and a
// "UPI reference (UTR) - 12 digits" field; the owner "No reference given ·
// Check this number in your bank or UPI app". And after PAYMENT MARKED the
// "Expires {date}" line stayed, though nothing expires for the payer then.
//
// The 48 h expiry rule itself is unchanged (open question for Hitesh); only
// the line is hidden once the payment is marked.
export type PayModeInput = {
  upiId: string | null | undefined
  directPayStatus: string | null | undefined
}

export type PayModeCopy = {
  cash: boolean
  /** Organiser: the UTR field next to the mark-paid button. */
  showUtrField: boolean
  /** venueDirectPay key for the pay line in the payee block. */
  payLine: 'payDirectLine' | 'payDirectCashLine'
  /** venueDirectPay key for the organiser's mark-paid button. */
  markPaidLabel: 'iPaid' | 'iPaidCash'
  /** Owner's proof box once marked paid: the UTR + bank check, or the cash line. */
  ownerProof: 'utr' | 'cash'
  /** "Expires {date}": only while waiting for the payment to be marked. */
  showExpires: boolean
}

export function payModeCopy(b: PayModeInput): PayModeCopy {
  const cash = !b.upiId?.trim()
  return {
    cash,
    showUtrField: !cash,
    payLine: cash ? 'payDirectCashLine' : 'payDirectLine',
    markPaidLabel: cash ? 'iPaidCash' : 'iPaid',
    ownerProof: cash ? 'cash' : 'utr',
    showExpires: b.directPayStatus !== 'PAID_MARKED',
  }
}
