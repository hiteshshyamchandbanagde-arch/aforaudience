import { randomInt } from 'crypto'
import { TICKET_CODE_ALPHABET } from './ticket-code'

// B3 (23 Dec) - one person, one seat + guest tickets. Pure (no Prisma)
// so scripts/guest-seat.test.ts can load it.
//
// "Has a seat" for an event = an own CONFIRMED booking, or an ACCEPTED
// companion tag on a CONFIRMED booking, for that event.
// Guests follow the ticket: a tag is visible/usable only while its
// booking is CONFIRMED (no enum change; derived from booking status).

export type SeatHolding = {
  ownBookings: { status: string }[]
  acceptedTags: { status: string; bookingStatus: string }[]
}

export function hasSeatForEvent(h: SeatHolding): boolean {
  if (h.ownBookings.some((b) => b.status === 'CONFIRMED')) return true
  return h.acceptedTags.some((t) => t.status === 'ACCEPTED' && t.bookingStatus === 'CONFIRMED')
}

/** A guest request/ticket exists for the guest only while the host's booking is CONFIRMED. */
export function tagLive(bookingStatus: string): boolean {
  return bookingStatus === 'CONFIRMED'
}

export const alreadyGoingMessage = (name: string) => `${name} is already going.`
export const ACCEPT_HAS_SEAT_MESSAGE = 'You already have a ticket for this show.'
export const buyWhileGuestMessage = (host: string) =>
  `${host} already has a seat for you. Buying your own ticket gives that seat back to ${host}.`
/**
 * B9-9 (23 Dec) - who cancelled the guest's seat. The host is named only
 * when the host did it: an organiser cancel once told Atul's guest "Atul
 * cancelled your seat" though Atul did nothing.
 *   HOST       the host cancelled their own booking
 *   ORGANISER  the organiser (or an admin for them) cancelled the event
 *   SYSTEM     the platform cancelled the event because it has no venue
 */
export type SeatCancelCause = 'HOST' | 'ORGANISER' | 'SYSTEM'
export function seatCancelledPush(cause: SeatCancelCause, host: string, event: string, date: string, reason?: 'venue_changed' | 'schedule_changed' | null): string {
  if (cause === 'ORGANISER') return `${event} (${date}) was cancelled by the organiser.`
  if (cause === 'SYSTEM') return `${event} (${date}) was cancelled: no venue.`
  // B4 part 2 (23 Dec) - after a venue / date, time or city change the guest is told why.
  const why = reason === 'schedule_changed' ? ', after the date, time or city changed' : reason === 'venue_changed' ? ', after the venue changed' : ''
  return `${host} cancelled their booking for ${event}, ${date}${why}, so your guest seat is cancelled too.`
}
export const CANCELLED_DO_NOT_ADMIT = 'Do not admit. This ticket was cancelled and refunded.'

/** Accept popup: "going" before the show starts, "went" only after it. */
export function acceptPromptKind(eventDate: Date | string, now: Date = new Date()): 'going' | 'went' {
  return new Date(eventDate).getTime() > now.getTime() ? 'going' : 'went'
}
export const acceptGoingQuestion = (event: string, host: string) => `Are you going to ${event} with ${host}?`

// ── Guest code ── same alphabet/format family as ticketCode (AFA-XXXX-XXXX),
// prefix AFG so it is clearly a guest code.
export const GUEST_CODE_PREFIX = 'AFG'
const GROUP = 4
export const GUEST_CODE_RE = new RegExp(`^${GUEST_CODE_PREFIX}-[${TICKET_CODE_ALPHABET}]{${GROUP}}-[${TICKET_CODE_ALPHABET}]{${GROUP}}$`)

export function generateGuestCode(): string {
  let body = ''
  for (let i = 0; i < GROUP * 2; i++) body += TICKET_CODE_ALPHABET[randomInt(TICKET_CODE_ALPHABET.length)]
  return `${GUEST_CODE_PREFIX}-${body.slice(0, GROUP)}-${body.slice(GROUP)}`
}

/** Canonical guest code, or null. Requires the AFG prefix (AFA codes stay buyer codes). */
export function normalizeGuestCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, '')
  if (!s.startsWith(GUEST_CODE_PREFIX) || s.length !== GUEST_CODE_PREFIX.length + GROUP * 2) return null
  const b = s.slice(GUEST_CODE_PREFIX.length)
  const code = `${GUEST_CODE_PREFIX}-${b.slice(0, GROUP)}-${b.slice(GROUP)}`
  return GUEST_CODE_RE.test(code) ? code : null
}

// ── Door rule ── (FIX-1, 23 Dec eve) a seat with an ACCEPTED guest belongs
// to that guest. The buyer QR admits the buyer plus the seats without an
// accepted guest (seats - acceptedGuests); accepted guests not yet in stay
// expected and enter with their own guest QR (or from the buyer's scan
// result), before or after the buyer, once each. Total people in never
// exceeds seats. Decided under the booking row lock by the routes.

export type DoorState = {
  bookingStatus: string
  seats: number
  bookingCheckedInAt: Date | string | null
  guestsIn: number // ACCEPTED tags on this booking with checkedInAt
  acceptedGuests: number // ACCEPTED tags on this booking
}

const seatCount = (n: number) => Math.max(1, Math.floor(n || 0))
/** Seats the buyer QR admits: the buyer plus seats with no accepted guest. */
export function buyerAdmits(seats: number, acceptedGuests: number): number {
  const n = seatCount(seats)
  return Math.min(n, Math.max(1, n - Math.max(0, acceptedGuests)))
}

/** People in on one booking: a checked-in buyer counts 1 + free seats, each guest separately. Never more than seats. */
export function peopleIn(p: { seats: number; bookingCheckedIn: boolean; acceptedGuests: number; guestsIn: number }): number {
  const n = seatCount(p.seats)
  const buyer = p.bookingCheckedIn ? buyerAdmits(n, p.acceptedGuests) : 0
  return Math.min(n, buyer + Math.max(0, p.guestsIn))
}

export const TAG_AFTER_CHECKIN_MESSAGE = 'This ticket is already checked in, so its seats are used. No more guests can be added.'
/** Rule 6: once the buyer has checked in, no tag can be added or accepted on that booking. */
export function guestChangeBlocked(bookingCheckedInAt: Date | string | null | undefined): string | null {
  return bookingCheckedInAt ? TAG_AFTER_CHECKIN_MESSAGE : null
}

export type DoorDecision =
  | { ok: true; admit: number; inAfter: number }
  | { ok: false; reason: 'CANCELLED' | 'NOT_CONFIRMED' | 'ALREADY_CHECKED_IN' | 'FULL'; message: string; at?: Date | string | null }

/** "18:05" in IST. */
export function doorTime(at: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(new Date(at))
}
export const alreadyInMessage = (at: Date | string) => `Already checked in at ${doorTime(at)}.`

function statusBlock(s: DoorState): DoorDecision | null {
  if (s.bookingStatus === 'CANCELLED' || s.bookingStatus === 'REFUNDED') {
    return { ok: false, reason: 'CANCELLED', message: CANCELLED_DO_NOT_ADMIT }
  }
  if (s.bookingStatus !== 'CONFIRMED') {
    return { ok: false, reason: 'NOT_CONFIRMED', message: `Booking status is ${s.bookingStatus}, not confirmed - can't check in.` }
  }
  return null
}

export function buyerDoorDecision(s: DoorState): DoorDecision {
  const block = statusBlock(s)
  if (block) return block
  if (s.bookingCheckedInAt) {
    return { ok: false, reason: 'ALREADY_CHECKED_IN', message: alreadyInMessage(s.bookingCheckedInAt), at: s.bookingCheckedInAt }
  }
  const admit = buyerAdmits(s.seats, s.acceptedGuests)
  return { ok: true, admit, inAfter: peopleIn({ seats: s.seats, bookingCheckedIn: true, acceptedGuests: s.acceptedGuests, guestsIn: s.guestsIn }) }
}

export function guestDoorDecision(s: DoorState & { guestCheckedInAt: Date | string | null }): DoorDecision {
  const block = statusBlock(s)
  if (block) return block
  const seats = seatCount(s.seats)
  if (s.guestCheckedInAt) {
    return { ok: false, reason: 'ALREADY_CHECKED_IN', message: alreadyInMessage(s.guestCheckedInAt), at: s.guestCheckedInAt }
  }
  const now = peopleIn({ seats, bookingCheckedIn: !!s.bookingCheckedInAt, acceptedGuests: s.acceptedGuests, guestsIn: s.guestsIn })
  if (now >= seats) {
    return { ok: false, reason: 'FULL', message: `All ${seats} seats on this booking are already checked in.` }
  }
  return { ok: true, admit: 1, inAfter: now + 1 }
}

/** Buyer scan when some seats belong to accepted guests. */
export const buyerAdmitMessage = (admit: number, seats: number) =>
  `Admit ${admit} of ${seats}. ${seats - admit} ${seats - admit === 1 ? 'seat is' : 'seats are'} for named guests.`

export const guestInMessage = (guest: string, host: string, inAfter: number, seats: number) =>
  `${guest}, guest of ${host}. ${inAfter} of ${seats} in.`

/** C4 - the tagging box shows only when the booking has a free extra seat. */
export function showTaggingBox(seats: number, liveTags: number): boolean {
  return seats >= 2 && liveTags < seats - 1
}
