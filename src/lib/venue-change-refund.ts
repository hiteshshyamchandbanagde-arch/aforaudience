// B4 (23 Dec 2026, Hitesh) - a ticket holder may leave with a FULL refund
// (booking fee included) when the venue is lost or the event was moved to
// another venue. This is NOT a "buyer cancels" case (refund-policy.ts
// tiers do not apply): the refund reason is `venue_changed`.
//
//   - Venue lost (isVenueLost): offer open at any time before the show.
//   - Moved to another venue (a confirmed venue booking was cancelled and a
//     different venue is now CONFIRMED, confirmed after the ticket was
//     bought): offer open until 24 h before the show.
//
// No column: derived from VenueBooking rows like isVenueLost. A move of the
// DATE alone leaves no row behind today, so it is not detected here (needs
// a column - flagged in the B4 status file).
import { isVenueLost } from '@/lib/venue-lost'

export const VENUE_CHANGE_REFUND_REASON = 'venue_changed'
export const VENUE_MOVED_OFFER_CUTOFF_MS = 24 * 60 * 60 * 1000
export const VENUE_CHANGE_OFFER_CLOSED = "The full refund offer isn't open for this ticket."

export type VenueChangeRow = {
  status: string
  confirmedAt?: Date | string | null
  venueId?: string | null
}

export type VenueChangeOffer = { open: false; kind: null } | { open: true; kind: 'venue_lost' | 'venue_moved' }

const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : NaN)

export function venueChangeRefundOffer(p: {
  bookingStatus: string
  bookingCreatedAt: Date | string
  venueBookings: VenueChangeRow[] | null | undefined
  eventStart: Date
  now: Date
}): VenueChangeOffer {
  const closed = { open: false as const, kind: null }
  if (p.bookingStatus !== 'CONFIRMED') return closed
  const msLeft = p.eventStart.getTime() - p.now.getTime()
  if (msLeft <= 0) return closed
  const rows = p.venueBookings ?? []
  if (isVenueLost(null, rows)) return { open: true, kind: 'venue_lost' }
  if (msLeft < VENUE_MOVED_OFFER_CUTOFF_MS) return closed
  const bought = t(p.bookingCreatedAt)
  const lost = rows.filter((r) => (r.status === 'CANCELLED' || r.status === 'REFUNDED') && r.confirmedAt)
  const moved = rows.some(
    (r) => r.status === 'CONFIRMED' && t(r.confirmedAt) > bought && lost.some((l) => l.venueId !== r.venueId && t(l.confirmedAt) <= bought),
  )
  return moved ? { open: true, kind: 'venue_moved' } : closed
}

/** Full refund for a venue change: everything paid online, fee included. Nothing for free / pay at entry. */
export function venueChangeRefundAmount(b: { totalAmount: number; paymentMethod?: string | null }): number {
  if (b.paymentMethod === 'AT_ENTRY') return 0
  return Math.max(0, b.totalAmount)
}
