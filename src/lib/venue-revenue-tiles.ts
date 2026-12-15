// BUG-2612-004 - the venue owner Bookings page's revenue tiles, as a pure
// function so the maths is self-tested.
//
// Gross amounts only (the rental fee the organiser pays), not netted against
// the platform's booking fee. "This month" is by event date (fromDate) in
// India's month (BUG-2609-087).
//
// Pending value = requests waiting for accept/reject PLUS accepted
// direct-payment bookings the organiser hasn't paid yet (status PENDING with
// directPayStatus AWAITING_PAYMENT / PAID_MARKED, e.g. after "Accept as cash
// only"). Before this those counted in no tile at all.
import { istMonthKey } from './format-date'

export type RevenueTileBooking = {
  fromDate: string | Date
  amount: number
  status: string
  directPayStatus?: string | null
}

export type RevenueTiles = {
  thisMonthRevenue: number
  totalRevenue: number
  pendingValue: number
}

const UNPAID_DIRECT_PAY = new Set(['AWAITING_PAYMENT', 'PAID_MARKED'])

/** Waiting for the owner's accept/reject (the "Pending (n)" list). */
export function isPendingRequest(b: RevenueTileBooking): boolean {
  return b.status === 'PENDING' && !b.directPayStatus
}

/** Accepted direct-payment booking whose payment isn't confirmed yet. */
export function isAwaitingDirectPayment(b: RevenueTileBooking): boolean {
  return b.status === 'PENDING' && !!b.directPayStatus && UNPAID_DIRECT_PAY.has(b.directPayStatus)
}

export function venueRevenueTiles(bookings: RevenueTileBooking[], now: Date = new Date()): RevenueTiles {
  const thisMonth = istMonthKey(now)
  let thisMonthRevenue = 0
  let totalRevenue = 0
  let pendingValue = 0
  for (const b of bookings) {
    if (b.status === 'CONFIRMED') {
      totalRevenue += b.amount
      if (istMonthKey(b.fromDate) === thisMonth) thisMonthRevenue += b.amount
    } else if (isPendingRequest(b) || isAwaitingDirectPayment(b)) {
      pendingValue += b.amount
    }
  }
  return { thisMonthRevenue, totalRevenue, pendingValue }
}
