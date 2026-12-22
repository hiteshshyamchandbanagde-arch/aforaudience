// BUG-2612-038 - the venue owner's Bookings badge counts only bookings that
// need the OWNER's action. Before, it counted every status PENDING booking,
// which includes accepted direct-payment bookings waiting on the ORGANISER
// (AWAITING_PAYMENT), and it was fetched once per page, so it stayed after
// "Confirm payment received" until a reload.
//
// Needs the owner's action:
//   - a new request waiting for accept / reject (PENDING, no direct pay yet)
//   - the organiser marked it paid (PAID_MARKED) and the 48 h window is open
import { isDirectPayExpired } from './venue-direct-pay'

export type OwnerActionBooking = {
  status: string
  directPayStatus?: string | null
  expiresAt?: string | Date | null
}

export function needsOwnerAction(b: OwnerActionBooking, now: number = Date.now()): boolean {
  if (b.status !== 'PENDING') return false
  if (!b.directPayStatus) return true
  if (b.directPayStatus !== 'PAID_MARKED') return false
  return !isDirectPayExpired({ directPayStatus: b.directPayStatus, expiresAt: b.expiresAt ?? null }, now)
}

export function ownerActionCount(bookings: OwnerActionBooking[], now: number = Date.now()): number {
  return bookings.filter((b) => needsOwnerAction(b, now)).length
}
