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
  // Batch 3 item 2 - unpaid pay-at-door seats released before the start.
  doorReleasedAt?: Date | string | null
  seats: unknown
  // number of PlusOne rows linked to this booking (or the rows themselves)
  plusOnes?: number | unknown[]
}

export const PLUS_ONE_SECTION = 'General'

export function holdsCapacity(b: OccupancyBooking, now: Date = new Date()): boolean {
  // Batch 3 item 2 - released pay-at-door seats are back on sale (status
  // stays CONFIRMED for history and sales splits).
  if (b.status === 'CONFIRMED') return !b.doorReleasedAt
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
      { status: 'CONFIRMED' as const, doorReleasedAt: null },
      { status: 'PENDING' as const, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    ],
  }
}

// Select that gives bookingSections() everything it needs.
export const OCCUPANCY_BOOKING_SELECT = {
  eventId: true,
  status: true,
  expiresAt: true,
  doorReleasedAt: true,
  seats: true,
  _count: { select: { plusOnes: true } },
} as const

type OccupancyRow = {
  eventId: string
  status: string
  expiresAt: Date | null
  doorReleasedAt?: Date | null
  seats: unknown
  _count: { plusOnes: number }
}

export function toOccupancyBooking(r: OccupancyRow): OccupancyBooking {
  return { status: r.status, expiresAt: r.expiresAt, doorReleasedAt: r.doorReleasedAt ?? null, seats: r.seats, plusOnes: r._count.plusOnes }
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

// BUG-2609-076 part 5 - "You're one of N people supporting..." counts
// people, not seats: one booker with 4 seats (or several bookings) is one
// supporter. Pure, so it is self-tested (scripts/supporter-count.test.ts).
export function distinctSupporters(
  bookings: { userId: string; status: string; expiresAt?: Date | string | null }[],
  now: Date = new Date(),
): number {
  const users = new Set<string>()
  for (const b of bookings) if (holdsCapacity({ ...b, seats: {} }, now)) users.add(b.userId)
  return users.size
}

// Contribution-moment screen (post-seat-confirm) needs a live "N people
// supporting this show" count. Event.availableSeats is not live (only set
// at creation and touched by +1), so this reads the Booking rows that hold
// capacity (CONFIRMED + not-yet-expired PENDING, the same rule POST
// /api/bookings uses) and counts distinct bookers (BUG-2609-076 part 5; it
// used to count seats, so one 4-seat booking read "one of 4 people").
export async function getSupporterCount(event: { id: string }): Promise<number> {
  const now = new Date()
  const prisma = await db()
  const rows = await prisma.booking.findMany({
    where: { eventId: event.id, ...holdingBookingWhere(now) },
    select: { userId: true, status: true, expiresAt: true },
  })
  return distinctSupporters(rows, now)
}

// resolveArtistName() moved to contribution-line.ts as resolveSupportedArtistName()
// (30 Nov follow-up: no event-title fallback, +1 artist first).
