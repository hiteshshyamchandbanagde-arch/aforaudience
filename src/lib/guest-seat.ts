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
export const seatCancelledPush = (host: string, event: string, date: string) =>
  `${host} cancelled your seat for ${event}, ${date}.`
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

// ── Door rule ── total people let in per booking never exceeds seats.
// The buyer QR admits every seat not already used by a guest QR; once the
// buyer QR is used the booking counts all its seats as in (checkin-counts).
// Each named guest enters once.

export type DoorState = {
  bookingStatus: string
  seats: number
  bookingCheckedInAt: Date | string | null
  guestsIn: number // ACCEPTED tags on this booking with checkedInAt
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
  const seats = Math.max(1, Math.floor(s.seats || 0))
  if (s.bookingCheckedInAt) {
    return { ok: false, reason: 'ALREADY_CHECKED_IN', message: alreadyInMessage(s.bookingCheckedInAt), at: s.bookingCheckedInAt }
  }
  const remaining = seats - Math.max(0, s.guestsIn)
  if (remaining <= 0) {
    return { ok: false, reason: 'FULL', message: `All ${seats} seats on this booking are already checked in.` }
  }
  return { ok: true, admit: remaining, inAfter: seats }
}

export function guestDoorDecision(s: DoorState & { guestCheckedInAt: Date | string | null }): DoorDecision {
  const block = statusBlock(s)
  if (block) return block
  const seats = Math.max(1, Math.floor(s.seats || 0))
  if (s.guestCheckedInAt) {
    return { ok: false, reason: 'ALREADY_CHECKED_IN', message: alreadyInMessage(s.guestCheckedInAt), at: s.guestCheckedInAt }
  }
  if (s.bookingCheckedInAt || s.guestsIn >= seats) {
    return { ok: false, reason: 'FULL', message: `All ${seats} seats on this booking are already checked in.` }
  }
  return { ok: true, admit: 1, inAfter: s.guestsIn + 1 }
}

export const guestInMessage = (guest: string, host: string, inAfter: number, seats: number) =>
  `${guest}, guest of ${host}. ${inAfter} of ${seats} in.`

/** C4 - the tagging box shows only when the booking has a free extra seat. */
export function showTaggingBox(seats: number, liveTags: number): boolean {
  return seats >= 2 && liveTags < seats - 1
}
