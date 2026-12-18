// GEN-2612-006 - split organiser sales into what is already collected and
// what is still due at the door. AFA never collects pay-at-entry money, so
// it must not read as "Gross Revenue".
//   Collected   = paid online, or AT_ENTRY and checked in (ATTENDED).
//   Due at entry = AT_ENTRY still RESERVED.
//   No-show     = AT_ENTRY marked NO_SHOW (in neither total).
// Only CONFIRMED bookings count. Amount = subtotal + booking fee.

export type SalesSplitBooking = {
  status: string
  paymentMethod: string | null
  attendance: string | null
  subtotalAmount: number
  bookingFeeAmount: number
}

export type SalesSplit = {
  collected: number
  dueAtEntry: number
  noShow: number
  expectedTotal: number
  /** true when any CONFIRMED booking is pay-at-entry (UI shows Due tile). */
  hasAtEntry: boolean
}

export function splitSales(bookings: SalesSplitBooking[]): SalesSplit {
  let collected = 0
  let dueAtEntry = 0
  let noShow = 0
  let hasAtEntry = false
  for (const b of bookings) {
    if (b.status !== 'CONFIRMED') continue
    const amount = (b.subtotalAmount || 0) + (b.bookingFeeAmount || 0)
    if (b.paymentMethod !== 'AT_ENTRY') {
      collected += amount
      continue
    }
    hasAtEntry = true
    if (b.attendance === 'ATTENDED') collected += amount
    else if (b.attendance === 'NO_SHOW') noShow += amount
    else dueAtEntry += amount
  }
  return { collected, dueAtEntry, noShow, expectedTotal: collected + dueAtEntry, hasAtEntry }
}
