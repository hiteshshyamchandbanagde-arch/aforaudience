// 30 Nov walkthrough follow-up - the "You're going" screen
// (ContributionMoment.tsx) said "supporting {event title}'s show" whenever
// the lineup was empty, because the old resolveArtistName() fell back to
// the event title. The line now names who the booking supports:
//   1. the artist this booking is a +1 for (PlusOne -> Performance),
//   2. else the headliner (first lineup slot, the app's usual read),
//   3. else the organiser,
//   4. else "supporting the show at {event}" - never "{title}'s show".
// Pure, so scripts/contribution-line.test.ts covers it without a DB.

type Named = { displayName: string | null; name: string } | null | undefined

const nameOf = (u: Named) => (u ? (u.displayName || u.name || '').trim() || null : null)

/** Who the booking supports, by name: the +1's artist, else the headliner. Null when neither exists. */
export function resolveSupportedArtistName(
  plusOneArtists: Named[],
  lineup: { artist: { user: Named } }[]
): string | null {
  for (const u of plusOneArtists) {
    const n = nameOf(u)
    if (n) return n
  }
  return nameOf(lineup[0]?.artist.user)
}

// GEN-2612-016 (approved by Hitesh, 21 Dec) - the screen said "You're one
// of {count} people supporting ... every seat helps decide if this show
// happens": no minimum-audience rule exists, "1 people" read wrong, and it
// counted bookings, not seats. Now it counts SEATS and says only what is
// true:
//   headline  "You're in – {seats} seat(s)"
//   line      first booking -> "You're the first to book for {event}."
//             else          -> "{totalSeats} seats booked so far for {event}."
//   left      "{left} seat(s) left — bring more friends." (omitted when
//             capacity is unknown/unlimited (0) or nothing is left)
// Pure; scripts/contribution-line.test.ts.

export type GoingCopy = {
  /** {seats} */
  youreInSeatsOne: string
  /** {seats} */
  youreInSeatsMany: string
  /** {event} */
  firstToBookLine: string
  /** {totalSeats}, {event} */
  seatsBookedSoFarLine: string
  /** {left} */
  seatsLeftOne: string
  /** {left} */
  seatsLeftMany: string
}

export type GoingFacts = {
  /** Seats in this booking. */
  seats: number
  /** Seats held across the event's live bookings, this one included. */
  totalSeatsBooked: number
  /** No other live booking for the event. */
  isFirstBooking: boolean
  /** Seats still open; null = unlimited / unknown. */
  seatsLeft: number | null
  eventTitle: string
}

export function goingCopy(copy: GoingCopy, f: GoingFacts): { headline: string; line: string; leftLine: string | null } {
  const seats = Math.max(1, Math.floor(f.seats || 0))
  const headline = (seats === 1 ? copy.youreInSeatsOne : copy.youreInSeatsMany).replace('{seats}', String(seats))
  const total = Math.max(seats, Math.floor(f.totalSeatsBooked || 0))
  const line = f.isFirstBooking
    ? copy.firstToBookLine.replace('{event}', f.eventTitle)
    : copy.seatsBookedSoFarLine.replace('{totalSeats}', String(total)).replace('{event}', f.eventTitle)
  const left = f.seatsLeft == null ? null : Math.floor(f.seatsLeft)
  const leftLine = left == null || left <= 0 ? null : (left === 1 ? copy.seatsLeftOne : copy.seatsLeftMany).replace('{left}', String(left))
  return { headline, line, leftLine }
}

/** Seats one booking holds: numbered seats if any, else the GA section counts. */
export function bookingSeatCount(numberedSeats: number, sections: Record<string, number>): number {
  if (numberedSeats > 0) return numberedSeats
  return Object.values(sections).reduce((s, n) => s + (Number(n) || 0), 0)
}

// B6 item 7 (23 Dec phone test) - "{n} seats booked so far" counts paid
// seats only: CONFIRMED bookings, no unpaid holds and no artists' +1 comp
// seats (pass the sections without +1s). Capacity ("seats left") still
// counts every held seat.
export function paidSeatsBooked(rows: { status: string; numberedSeats: number; sections: Record<string, number> }[]): number {
  return rows
    .filter((r) => r.status === 'CONFIRMED')
    .reduce((sum, r) => sum + bookingSeatCount(r.numberedSeats, r.sections), 0)
}
