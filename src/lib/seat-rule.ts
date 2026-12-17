// BUG-2612-010 - per-person seat rule (Hitesh, 14 Dec 2026).
//
// 1. A +1 guest counts against capacity (BUG-2612-009, event-occupancy.ts).
// 2. Event.maxSeatsPerBooking is a PER-PERSON, PER-EVENT cap: a person's
//    seats = every CONFIRMED / unexpired-PENDING booking of theirs for the
//    event, where a +1 pledge counts as the supporter's own seat (1) - a
//    pledge attached to a booking that already holds seats adds nothing.
//    Bandu pledged +1 for Poonam (1 seat) -> he can reserve at most 3 more.
// 3. One person = one ticket per event (pay-at-entry and free events):
//    extra seats are added to the existing booking (same ticket code).
//
// Pure - no prisma import - so scripts/seat-rule.test.ts runs without a DB.
import { bookingSections, holdsCapacity, type OccupancyBooking } from '@/lib/event-occupancy'

export type PersonBooking = OccupancyBooking & { id?: string; userId: string }
export type PersonPlusOne = { userId?: string; bookingId: string }

// Seats `userId` holds for one event. `plusOnes` are PlusOne rows (any
// user's - only those linked to this person's bookings matter); a booking's
// own `plusOnes` count is honoured too.
export function personSeatsHeld(
  userId: string,
  bookings: PersonBooking[],
  plusOnes: PersonPlusOne[] = [],
  now: Date = new Date()
): number {
  let held = 0
  for (const b of bookings) {
    if (b.userId !== userId || !holdsCapacity(b, now)) continue
    const own = Array.isArray(b.plusOnes) ? b.plusOnes.length : Number(b.plusOnes || 0)
    const linked = b.id ? plusOnes.filter((p) => p.bookingId === b.id).length : 0
    const sections = bookingSections({ ...b, plusOnes: own + linked })
    held += Object.values(sections).reduce((s, n) => s + n, 0)
  }
  return held
}

export function remainingForPerson(event: { maxSeatsPerBooking: number }, held: number): number {
  return Math.max(0, event.maxSeatsPerBooking - Math.max(0, held))
}

// Refusal message when `requested` more seats would take the person past
// the cap, else null.
export function personSeatCapError(
  event: { maxSeatsPerBooking: number },
  held: number,
  requested: number
): string | null {
  if (held + requested <= event.maxSeatsPerBooking) return null
  const m = remainingForPerson(event, held)
  if (held > 0) {
    return `You already hold ${held} seat${held === 1 ? '' : 's'} for this show — you can add up to ${m} more.`
  }
  return `Max ${event.maxSeatsPerBooking} seats per person for this show.`
}

// A +1 pledge takes a seat only when the person has no booking to attach to.
export function plusOneSeatCost(hasBooking: boolean): number {
  return hasBooking ? 0 : 1
}

// Rule 3: may new seats be added to this existing booking? Only a
// CONFIRMED booking that moved no money online (pay-at-entry, free, +1
// comp) - an ONLINE booking is paid per booking and stays separate.
export function canAddToBooking(existing: { status: string; paymentMethod?: string | null }): boolean {
  return existing.status === 'CONFIRMED' && existing.paymentMethod !== 'ONLINE'
}

// { section: qty } after adding `extra` to an existing booking's seats.
export function mergeSeatMaps(existing: unknown, extra: Record<string, unknown>): Record<string, number> {
  const out = bookingSections({ status: 'CONFIRMED', seats: existing })
  for (const [section, qty] of Object.entries(extra)) {
    const n = Number(qty)
    if (Number.isFinite(n) && n > 0) out[section] = (out[section] || 0) + n
  }
  return out
}
