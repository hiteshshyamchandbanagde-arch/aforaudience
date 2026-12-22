// BUG-2612-043 - the venue owner Bookings page lists each booking exactly once.
//
// Before: every non-PENDING booking went under "Past Requests" (so a future
// CONFIRMED booking was "past"), and a direct-payment booking was ALSO shown
// in the "Venue bookings - direct payment" panel (it lists every booking with
// a directPayStatus), so it appeared twice.
//
// Now, by EVENT date (fromDate, India day):
//   - pending:  waiting for the owner's accept/reject (the Needs-your-action list)
//   - directPay: has a directPayStatus -> shown only in the direct-payment panel
//   - upcoming: event day >= today and not cancelled/declined/refunded/expired
//   - past:     event day < today, or cancelled/declined/refunded/expired
import { istDayKey } from './format-date'

export type GroupableBooking = {
  fromDate: string | Date
  status: string
  directPayStatus?: string | null
}

export type BookingGroups<T> = { pending: T[]; directPay: T[]; upcoming: T[]; past: T[] }

const CLOSED = new Set(['CANCELLED', 'DECLINED', 'REJECTED', 'REFUNDED', 'EXPIRED'])

export function groupVenueBookings<T extends GroupableBooking>(bookings: T[], now: Date = new Date()): BookingGroups<T> {
  const today = istDayKey(now)
  const groups: BookingGroups<T> = { pending: [], directPay: [], upcoming: [], past: [] }
  for (const b of bookings) {
    if (b.directPayStatus) groups.directPay.push(b)
    else if (b.status === 'PENDING') groups.pending.push(b)
    else if (!CLOSED.has(b.status) && istDayKey(b.fromDate) >= today) groups.upcoming.push(b)
    else groups.past.push(b)
  }
  const byDate = (a: T, b: T) => new Date(a.fromDate).getTime() - new Date(b.fromDate).getTime()
  groups.upcoming.sort(byDate)
  groups.past.sort((a, b) => byDate(b, a))
  return groups
}
