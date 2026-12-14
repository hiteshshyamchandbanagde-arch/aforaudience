// BUG-2612-009 - prisma is loaded lazily (inside the DB helpers below) so
// the pure GA occupancy helpers can be self-tested without DATABASE_URL.
async function db() {
  return (await import('@/lib/prisma')).default
}

// BUG-2612-009 - GA (flat / tiered, non-NUMBERED) occupancy.
// Event.availableSeats is NOT a live count: normal bookings never touch it
// (only the +1 path decremented it), so a GA show with 8 booked seats + one
// +1 read "99 left" of 100. The truth is the Booking rows themselves:
// CONFIRMED + not-yet-expired PENDING, summing the `seats` JSON map. A +1
// comp booking created before this fix stored `seats: {}` - the guest still
// takes a real place at the door, so a booking with empty `seats` that has a
// PlusOne counts as 1 "General".
export type OccupancyBooking = {
  status: string
  expiresAt?: Date | string | null
  seats: unknown
  // number of PlusOne rows linked to this booking (or the rows themselves)
  plusOnes?: number | unknown[]
}

export const PLUS_ONE_SECTION = 'General'

export function holdsCapacity(b: OccupancyBooking, now: Date = new Date()): boolean {
  if (b.status === 'CONFIRMED') return true
  if (b.status !== 'PENDING') return false
  if (b.expiresAt == null) return true
  return new Date(b.expiresAt).getTime() > now.getTime()
}

// { section: qty } this booking holds (ignores status - see holdsCapacity).
export function bookingSections(b: OccupancyBooking): Record<string, number> {
  const out: Record<string, number> = {}
  const raw = b.seats && typeof b.seats === 'object' && !Array.isArray(b.seats) ? (b.seats as Record<string, unknown>) : {}
  for (const [section, qty] of Object.entries(raw)) {
    const n = Number(qty)
    if (Number.isFinite(n) && n > 0) out[section] = (out[section] || 0) + n
  }
  const plusOnes = Array.isArray(b.plusOnes) ? b.plusOnes.length : Number(b.plusOnes || 0)
  if (Object.keys(out).length === 0 && plusOnes > 0) out[PLUS_ONE_SECTION] = 1
  return out
}

// Seats held per section across the bookings that hold capacity.
export function seatsHeldBySection(bookings: OccupancyBooking[], now: Date = new Date()): Record<string, number> {
  const out: Record<string, number> = {}
  for (const b of bookings) {
    if (!holdsCapacity(b, now)) continue
    for (const [section, qty] of Object.entries(bookingSections(b))) out[section] = (out[section] || 0) + qty
  }
  return out
}

export function seatsHeld(bookings: OccupancyBooking[], now: Date = new Date()): number {
  return Object.values(seatsHeldBySection(bookings, now)).reduce((s, n) => s + n, 0)
}

export function gaAvailable(event: { totalSeats: number }, bookings: OccupancyBooking[], now: Date = new Date()): number {
  return Math.max(0, event.totalSeats - seatsHeld(bookings, now))
}

// Prisma `where` for bookings that hold capacity right now.
export function holdingBookingWhere(now: Date = new Date()) {
  return {
    OR: [
      { status: 'CONFIRMED' as const },
      { status: 'PENDING' as const, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    ],
  }
}

// Select that gives bookingSections() everything it needs.
export const OCCUPANCY_BOOKING_SELECT = {
  eventId: true,
  status: true,
  expiresAt: true,
  seats: true,
  _count: { select: { plusOnes: true } },
} as const

type OccupancyRow = {
  eventId: string
  status: string
  expiresAt: Date | null
  seats: unknown
  _count: { plusOnes: number }
}

export function toOccupancyBooking(r: OccupancyRow): OccupancyBooking {
  return { status: r.status, expiresAt: r.expiresAt, seats: r.seats, plusOnes: r._count.plusOnes }
}

// Live GA seats held per event id (one query for a whole listing).
export async function getGaHeldByEvent(eventIds: string[], now: Date = new Date()): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  if (eventIds.length === 0) return out
  const prisma = await db()
  const rows = (await prisma.booking.findMany({
    where: { eventId: { in: eventIds }, ...holdingBookingWhere(now) },
    select: OCCUPANCY_BOOKING_SELECT,
  })) as OccupancyRow[]
  const byEvent: Record<string, OccupancyBooking[]> = {}
  for (const r of rows) (byEvent[r.eventId] ||= []).push(toOccupancyBooking(r))
  for (const id of eventIds) out[id] = seatsHeld(byEvent[id] || [], now)
  return out
}

// Live GA seats left for one event.
export async function getGaAvailable(event: { id: string; totalSeats: number }, now: Date = new Date()): Promise<number> {
  const held = (await getGaHeldByEvent([event.id], now))[event.id] || 0
  return Math.max(0, event.totalSeats - held)
}

// Contribution-moment screen (post-seat-confirm) needs a live "N people
// supporting this show" count - a real seats-taken tally, not a display
// availability number.
//
// Event.availableSeats looks like it should already be this, but it
// isn't: grepping every write site shows it's only ever set once at
// event creation (POST /api/events) and decremented by the unrelated
// "+1 companion" feature (src/lib/plus-one.ts) - POST /api/bookings
// never touches it. Confirmed live (12 Sep) booking a real QA event
// through the actual seat-confirm flow: the contribution card showed
// "0 people supporting" right after a real booking, because this
// helper's first version read that same stale field. Real capacity
// checks in POST /api/bookings instead aggregate live Booking rows
// (CONFIRMED + not-yet-expired PENDING) - same query this mirrors, so
// the count here always matches what capacity checking already treats
// as "taken".
export async function getSupporterCount(event: {
  id: string
  venueId: string | null
}, seatingMode: 'GENERAL_ADMISSION' | 'NUMBERED' | undefined): Promise<number> {
  const now = new Date()
  const prisma = await db()

  if (seatingMode === 'NUMBERED' && event.venueId) {
    return prisma.bookingSeat.count({
      where: {
        booking: {
          eventId: event.id,
          OR: [
            { status: 'CONFIRMED' },
            { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
      },
    })
  }

  // GA/flat bookings store `seats` as a { sectionName: qty } JSON map
  // (empty for NUMBERED bookings, which is why those are counted via
  // bookingSeat rows above instead) - same shape POST /api/bookings'
  // own capacity check sums.
  // BUG-2612-009: same rule as capacity (+1 comp bookings count as 1).
  return (await getGaHeldByEvent([event.id], now))[event.id] || 0
}

// First (lowest-slot) confirmed lineup entry is this app's established
// "headliner" convention - same read EventDetailClientPage.tsx uses to
// name a performer (p.artist.user.displayName || p.artist.user.name).
// Falls back to the event's own title when no artist is listed (a DJ
// night/open mic with no fixed lineup, or lineup not yet confirmed) -
// never leaves the contribution card referring to a blank name.
export function resolveArtistName(
  event: { title: string; lineup: { artist: { user: { displayName: string | null; name: string } } }[] }
): string {
  const first = event.lineup[0]
  if (!first) return event.title
  return first.artist.user.displayName || first.artist.user.name
}
