// Batch 3 item 2 (Hitesh, 23 Dec 2026) - pay at the door: "tickets must be
// scanned at least 30 minutes before the show starts, otherwise released and
// marked no-show".
//
// Pure (no Prisma, no React) so scripts/door-release.test.ts checks every
// boundary, and client components can show the same time.
//
// Rule:
//   - only AT_ENTRY bookings with an amount above 0, status CONFIRMED,
//     entryPaidAt null, nobody on the booking checked in (buyer or guest).
//     Free tickets, online and UPI-paid bookings are never released.
//   - due at start - 30 min (+ the organiser's one extra 15 min). At exactly
//     30:00 before the start the seats are released.
//   - a booking made LESS than 30 min before the start is not released by
//     this rule until the show starts (+ extra).
//   - released = attendance NO_SHOW + doorReleasedAt; status stays CONFIRMED
//     so history and sales splits stay right, but the seats no longer hold
//     capacity (src/lib/event-occupancy.ts).
// All times are India time (the event's start is IST, src/lib/event-instant.ts).

import { istInstant } from './event-instant'

export const DOOR_RELEASE_LEAD_MIN = 30
export const DOOR_RELEASE_EXTRA_MIN = 15
const MIN_MS = 60_000

export type DoorReleaseEvent = {
  date: Date | string
  startTime: string
  doorReleaseExtraMin?: number | null
}

export type DoorReleaseBooking = {
  status: string
  paymentMethod: string | null | undefined
  totalAmount: number | string | null | undefined
  entryPaidAt?: Date | string | null
  checkedInAt?: Date | string | null
  doorReleasedAt?: Date | string | null
  createdAt: Date | string
}

/** 0 or 15: anything else stored is treated as 0. */
export function extraMinutes(ev: Pick<DoorReleaseEvent, 'doorReleaseExtraMin'>): number {
  return ev.doorReleaseExtraMin === DOOR_RELEASE_EXTRA_MIN ? DOOR_RELEASE_EXTRA_MIN : 0
}

function startAt(ev: DoorReleaseEvent): Date {
  return istInstant(ev.date, ev.startTime, '00:00')
}

/** True when the booking was made less than 30 minutes before the start. */
export function bookedLate(ev: DoorReleaseEvent, createdAt: Date | string): boolean {
  return new Date(createdAt).getTime() > startAt(ev).getTime() - DOOR_RELEASE_LEAD_MIN * MIN_MS
}

/**
 * When this booking's unpaid seats are released. createdAt is the booking's
 * creation time (null = a booking being made now / before booking).
 */
export function doorReleaseAt(ev: DoorReleaseEvent, createdAt: Date | string | null = null): Date {
  const start = startAt(ev).getTime()
  const extra = extraMinutes(ev) * MIN_MS
  if (createdAt != null && bookedLate(ev, createdAt)) return new Date(start + extra)
  return new Date(start - DOOR_RELEASE_LEAD_MIN * MIN_MS + extra)
}

/** The booking can be released by this rule at all (ignores the time). */
export function isDoorReleaseCandidate(b: DoorReleaseBooking, guestsIn = 0): boolean {
  if (b.status !== 'CONFIRMED') return false
  if (b.paymentMethod !== 'AT_ENTRY') return false
  const amount = Number(b.totalAmount) || 0
  if (!(amount > 0)) return false
  if (b.entryPaidAt) return false
  if (b.checkedInAt) return false
  if (guestsIn > 0) return false
  return true
}

/** Not written down yet, but the release time has come. */
export function isDoorReleaseDue(b: DoorReleaseBooking, ev: DoorReleaseEvent, now: Date = new Date(), guestsIn = 0): boolean {
  if (b.doorReleasedAt) return false
  if (!isDoorReleaseCandidate(b, guestsIn)) return false
  return now.getTime() >= doorReleaseAt(ev, b.createdAt).getTime()
}

/** Released, written down or due now (reads treat a due booking as released). */
export function isDoorReleased(b: DoorReleaseBooking, ev: DoorReleaseEvent, now: Date = new Date(), guestsIn = 0): boolean {
  if (b.doorReleasedAt && b.status === 'CONFIRMED' && !b.entryPaidAt && !b.checkedInAt) return true
  return isDoorReleaseDue(b, ev, now, guestsIn)
}

/** "6:30 pm" in India time. */
export function istClock(at: Date): string {
  const ist = new Date(at.getTime() + 330 * MIN_MS)
  const h24 = ist.getUTCHours()
  const m = ist.getUTCMinutes()
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'}`
}

/** "18:30" in India time (door staff screen). */
export function istClock24(at: Date): string {
  const ist = new Date(at.getTime() + 330 * MIN_MS)
  return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`
}

export const DOOR_RELEASE_NOTE_EN = 'Reach the door and pay by {time}. After that your seats are released.'
export const DOOR_RELEASE_LATE_NOTE_EN =
  'You booked less than 30 minutes before the start: reach the door and pay by {time}, when the show starts. After that your seats are released.'

/**
 * The ticket / PDF / email / before-booking line, or null when the booking is
 * not released by this rule (free, online, UPI, already paid).
 */
export function doorReleaseNote(
  ev: DoorReleaseEvent,
  createdAt: Date | string | null = null,
  templates: { normal?: string; late?: string } = {}
): string {
  const at = doorReleaseAt(ev, createdAt)
  const late = createdAt != null && bookedLate(ev, createdAt)
  const t = late ? templates.late ?? DOOR_RELEASE_LATE_NOTE_EN : templates.normal ?? DOOR_RELEASE_NOTE_EN
  return t.replace('{time}', istClock(at))
}

/** Door staff answer for a released ticket: "Released at 18:30. Seats left: 4". */
export function releasedDoorMessage(releasedAt: Date, seatsLeft: number): string {
  return `Released at ${istClock24(releasedAt)}. Seats left: ${Math.max(0, seatsLeft)}`
}

/** Late arrival: let in after payment only when the booking's seats are still free. */
export function canReadmitReleased(seatsNeeded: number, seatsLeft: number): boolean {
  return seatsNeeded > 0 && seatsLeft >= seatsNeeded
}

/** The organiser's one "Wait 15 more minutes": allowed once, before the release time passes too far (until the start). */
export function canExtendDoorRelease(ev: DoorReleaseEvent, now: Date = new Date()): boolean {
  if (extraMinutes(ev) !== 0) return false
  return now.getTime() < startAt(ev).getTime()
}
