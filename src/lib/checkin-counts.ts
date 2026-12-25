// BUG-2612-011 - the door counts are PEOPLE, not tickets. A booking of 3
// seats is 3 people at the door; "3 of 3 checked in" for 9 guests misled
// the organiser. A checked-in booking counts all its seats; an accepted
// companion checked in on a booking that itself isn't yet counts 1.

export type CheckinBooking = {
  seats: unknown
  checkedInAt: Date | string | null
  attendance?: 'RESERVED' | 'ATTENDED' | 'NO_SHOW' | string | null
  /** Batch 4 A2 item 3 - an unpaid pay-at-door booking whose seats were released. */
  released?: boolean
  companions?: { checkedInAt: Date | string | null }[]
}

/** People on one booking: the sum of its seat quantities (at least 1). */
export function bookingPeople(seats: unknown): number {
  if (!seats || typeof seats !== 'object') return 1
  let n = 0
  for (const q of Object.values(seats as Record<string, unknown>)) {
    const v = Number(q)
    if (Number.isFinite(v) && v > 0) n += Math.floor(v)
  }
  return Math.max(1, n)
}

/**
 * People checked in on one booking (never more than its seats).
 * B3 FIX-1 (23 Dec eve): `companions` are the booking's ACCEPTED guests. A
 * seat with an accepted guest belongs to that guest, so a checked-in buyer
 * counts 1 + the seats without an accepted guest, and each guest counts
 * once they are in themselves. Same rule as peopleIn in guest-seat.ts.
 */
export function bookingPeopleCheckedIn(b: CheckinBooking): number {
  const seats = bookingPeople(b.seats)
  const companions = b.companions ?? []
  const companionsIn = companions.filter((c) => !!c.checkedInAt).length
  const buyer = b.checkedInAt ? Math.min(seats, Math.max(1, seats - companions.length)) : 0
  return Math.min(seats, buyer + companionsIn)
}

export type CheckinCounts = {
  tickets: number
  checkedInTickets: number
  people: number
  checkedInPeople: number
}

export function checkinCounts(bookings: CheckinBooking[]): CheckinCounts {
  let people = 0
  let checkedInPeople = 0
  let checkedInTickets = 0
  for (const b of bookings) {
    people += bookingPeople(b.seats)
    checkedInPeople += bookingPeopleCheckedIn(b)
    if (b.checkedInAt) checkedInTickets++
  }
  return { tickets: bookings.length, checkedInTickets, people, checkedInPeople }
}

/**
 * Reserved / Attended / No-show / Released, in people. Batch 4 A2 item 3 -
 * a released door booking (stored NO_SHOW) counts under Released only, so
 * nobody is counted twice. A booking with anyone checked in is never
 * released (door-release.ts), so Attended wins anyway.
 */
export function attendancePeople(bookings: CheckinBooking[]): { reserved: number; attended: number; noShow: number; released: number } {
  const out = { reserved: 0, attended: 0, noShow: 0, released: 0 }
  for (const b of bookings) {
    const n = bookingPeople(b.seats)
    if (b.released && b.attendance !== 'ATTENDED' && !b.checkedInAt) {
      out.released += n
      continue
    }
    if (b.attendance === 'ATTENDED') {
      // B3 FIX-1 - an accepted guest not yet in is still expected.
      const inNow = b.checkedInAt ? bookingPeopleCheckedIn(b) : n
      out.attended += inNow
      out.reserved += n - inNow
    }
    else if (b.attendance === 'NO_SHOW') out.noShow += n
    else if (b.attendance === 'RESERVED') out.reserved += n
  }
  return out
}
