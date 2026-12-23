// GEN-2612-006 - split organiser sales into what is already collected and
// what is still due at the door. AFA never collects pay-at-entry money, so
// it must not read as "Gross Revenue".
//   Collected   = paid online, or AT_ENTRY and checked in (ATTENDED).
//   Due at entry = AT_ENTRY still RESERVED.
//   No-show     = AT_ENTRY marked NO_SHOW (in neither total).
// B7 FIX-1 (23 Dec) - an AT_ENTRY booking is Collected once entryPaidAt is
// set (whoever entered first paid for all seats), or for old rows when
// ATTENDED. A paid booking is never a no-show amount.
// Only CONFIRMED bookings count. Amount = subtotal + booking fee.

export type SalesSplitBooking = {
  status: string
  paymentMethod: string | null
  attendance: string | null
  entryPaidAt?: Date | string | null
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

export type SaleClass = 'collected' | 'due' | 'noShow'

/** Amount a booking counts for on organiser sales (subtotal + booking fee). */
export function saleAmount(b: Pick<SalesSplitBooking, 'subtotalAmount' | 'bookingFeeAmount'>): number {
  return (b.subtotalAmount || 0) + (b.bookingFeeAmount || 0)
}

/**
 * GEN-2612-006b - per-booking classifier, so By event rows and the Revenue
 * over time charts use exactly the same rule as the Collected card.
 * null = not CONFIRMED (counts nowhere).
 */
export function classifySale(b: Pick<SalesSplitBooking, 'status' | 'paymentMethod' | 'attendance' | 'entryPaidAt'>): SaleClass | null {
  if (b.status !== 'CONFIRMED') return null
  if (b.paymentMethod !== 'AT_ENTRY') return 'collected'
  if (b.entryPaidAt) return 'collected'
  if (b.attendance === 'ATTENDED') return 'collected'
  if (b.attendance === 'NO_SHOW') return 'noShow'
  return 'due'
}

export function splitSales(bookings: SalesSplitBooking[]): SalesSplit {
  let collected = 0
  let dueAtEntry = 0
  let noShow = 0
  let hasAtEntry = false
  for (const b of bookings) {
    const cls = classifySale(b)
    if (!cls) continue
    if (b.paymentMethod === 'AT_ENTRY') hasAtEntry = true
    const amount = saleAmount(b)
    if (cls === 'collected') collected += amount
    else if (cls === 'noShow') noShow += amount
    else dueAtEntry += amount
  }
  return { collected, dueAtEntry, noShow, expectedTotal: collected + dueAtEntry, hasAtEntry }
}
