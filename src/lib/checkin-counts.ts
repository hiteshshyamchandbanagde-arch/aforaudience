// BUG-2612-011 - the door counts are PEOPLE, not tickets. A booking of 3
// seats is 3 people at the door; "3 of 3 checked in" for 9 guests misled
// the organiser. A checked-in booking counts all its seats; an accepted
// companion checked in on a booking that itself isn't yet counts 1.

export type CheckinBooking = {
  seats: unknown
  checkedInAt: Date | string | null
  attendance?: 'RESERVED' | 'ATTENDED' | 'NO_SHOW' | string | null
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

/** People checked in on one booking (never more than its seats). */
export function bookingPeopleCheckedIn(b: CheckinBooking): number {
  const seats = bookingPeople(b.seats)
  if (b.checkedInAt) return seats
  const companionsIn = (b.companions ?? []).filter((c) => !!c.checkedInAt).length
  return Math.min(seats, companionsIn)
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

/** Reserved / Attended / No-show, in people. */
export function attendancePeople(bookings: CheckinBooking[]): { reserved: number; attended: number; noShow: number } {
  const out = { reserved: 0, attended: 0, noShow: 0 }
  for (const b of bookings) {
    const n = bookingPeople(b.seats)
    if (b.attendance === 'ATTENDED') out.attended += n
    else if (b.attendance === 'NO_SHOW') out.noShow += n
    else if (b.attendance === 'RESERVED') out.reserved += n
  }
  return out
}
