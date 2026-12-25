// B3 (23 Dec) - one person, one seat + guest tickets.
// Fails on origin/qa: src/lib/guest-seat.ts does not exist, and the routes
// below do not enforce the rule.
//
//   npx tsx scripts/guest-seat.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  hasSeatForEvent, tagLive, acceptPromptKind, generateGuestCode, normalizeGuestCode, GUEST_CODE_RE,
  buyerDoorDecision, guestDoorDecision, guestInMessage, alreadyInMessage, showTaggingBox,
  CANCELLED_DO_NOT_ADMIT, alreadyGoingMessage, peopleIn, guestChangeBlocked, TAG_AFTER_CHECKIN_MESSAGE, buyerAdmitMessage, buyWhileGuestMessage, seatCancelledPush,
} from '../src/lib/guest-seat'
import { normalizeTicketCode, TICKET_CODE_RE } from '../src/lib/ticket-code'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (f: string) => readFileSync(f, 'utf8')

test('has a seat: own CONFIRMED booking, or ACCEPTED tag on a CONFIRMED booking', () => {
  assert.equal(hasSeatForEvent({ ownBookings: [], acceptedTags: [] }), false)
  assert.equal(hasSeatForEvent({ ownBookings: [{ status: 'CONFIRMED' }], acceptedTags: [] }), true)
  assert.equal(hasSeatForEvent({ ownBookings: [{ status: 'PENDING' }, { status: 'CANCELLED' }, { status: 'REFUNDED' }], acceptedTags: [] }), false)
  assert.equal(hasSeatForEvent({ ownBookings: [], acceptedTags: [{ status: 'ACCEPTED', bookingStatus: 'CONFIRMED' }] }), true)
  assert.equal(hasSeatForEvent({ ownBookings: [], acceptedTags: [{ status: 'PENDING', bookingStatus: 'CONFIRMED' }] }), false)
  assert.equal(hasSeatForEvent({ ownBookings: [], acceptedTags: [{ status: 'ACCEPTED', bookingStatus: 'REFUNDED' }] }), false)
  assert.equal(hasSeatForEvent({ ownBookings: [], acceptedTags: [{ status: 'ACCEPTED', bookingStatus: 'PENDING' }] }), false)
})

test('messages match the dispatch copy', () => {
  assert.equal(alreadyGoingMessage('Omkar'), 'Omkar is already going.')
  assert.equal(buyWhileGuestMessage('Atul'), 'Atul already has a seat for you. Buying your own ticket gives that seat back to Atul.')
  assert.equal(CANCELLED_DO_NOT_ADMIT, 'Do not admit. This ticket was cancelled and refunded.')
})

// B9-9 (23 Dec) - replaces the single "Atul cancelled your seat" copy: an
// organiser cancel named the host to the guest though the host did nothing.
test('B9-9: host cancel names the host', () => {
  assert.equal(seatCancelledPush('HOST', 'Atul', 'Jazz Night', '24 Dec'), 'Atul cancelled their booking for Jazz Night, 24 Dec, so your guest seat is cancelled too.')
})
// B4 part 2 (23 Dec) - guests are told the true reason after a venue / schedule change.
test('B4: host cancel after a change says what changed', () => {
  assert.equal(seatCancelledPush('HOST', 'Atul', 'Jazz Night', '24 Dec', 'schedule_changed'), 'Atul cancelled their booking for Jazz Night, 24 Dec, after the date, time or city changed, so your guest seat is cancelled too.')
  assert.equal(seatCancelledPush('HOST', 'Atul', 'Jazz Night', '24 Dec', 'venue_changed'), 'Atul cancelled their booking for Jazz Night, 24 Dec, after the venue changed, so your guest seat is cancelled too.')
})
test('B9-9: organiser cancel never names the host', () => {
  const m = seatCancelledPush('ORGANISER', 'Atul', 'Mausami ki Masti', '24 Dec')
  assert.equal(m, 'Mausami ki Masti (24 Dec) was cancelled by the organiser.')
  assert.doesNotMatch(m, /Atul/)
})
test('B9-9: system / no-venue cancel never names the host', () => {
  const m = seatCancelledPush('SYSTEM', 'Atul', 'Mausami ki Masti', '24 Dec')
  assert.equal(m, 'Mausami ki Masti (24 Dec) was cancelled: no venue.')
  assert.doesNotMatch(m, /Atul/)
})

test('guests follow the ticket: only CONFIRMED bookings', () => {
  assert.equal(tagLive('CONFIRMED'), true)
  for (const s of ['PENDING', 'CANCELLED', 'REFUNDED']) assert.equal(tagLive(s), false)
})

test('accept popup: going before the show, went after', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  assert.equal(acceptPromptKind('2026-12-24T12:00:00Z', now), 'going')
  assert.equal(acceptPromptKind('2026-12-22T12:00:00Z', now), 'went')
})

test('guest code: AFG family, distinct from buyer codes', () => {
  for (let i = 0; i < 200; i++) {
    const c = generateGuestCode()
    assert.match(c, GUEST_CODE_RE)
    assert.doesNotMatch(c, TICKET_CODE_RE)
    assert.equal(normalizeGuestCode(c.toLowerCase().replace(/-/g, ' ')), c)
  }
  assert.equal(normalizeGuestCode('AFA-2345-6789'), null)
  assert.equal(normalizeGuestCode('2345-6789'), null)
  assert.equal(normalizeTicketCode('AFG-2345-6789'), null)
})

// FIX-1 (23 Dec eve): a seat with an ACCEPTED guest belongs to that guest.
// acceptedGuests = ACCEPTED tags on the booking; guestsIn = those checked in.
const base = { bookingStatus: 'CONFIRMED', seats: 2, bookingCheckedInAt: null, guestsIn: 0, acceptedGuests: 1 }
const at = new Date('2026-12-24T12:35:00Z') // 18:05 IST

test('door FIX-1: buyer first then guest - the guest still gets in', () => {
  // Omkar (2 seats, Atul accepted) scans first: only Omkar is let in.
  assert.deepEqual(buyerDoorDecision(base), { ok: true, admit: 1, inAfter: 1 })
  // Atul arrives later with his own guest ticket.
  const g = guestDoorDecision({ ...base, bookingCheckedInAt: at, guestCheckedInAt: null })
  assert.deepEqual(g, { ok: true, admit: 1, inAfter: 2 })
})

test('door FIX-1: buyer admit copy', () => {
  assert.equal(buyerAdmitMessage(1, 2), 'Admit 1 of 2. 1 seat is for named guests.')
  assert.equal(buyerAdmitMessage(1, 3), 'Admit 1 of 3. 2 seats are for named guests.')
})

test('door FIX-1: guest first then buyer', () => {
  const g = guestDoorDecision({ ...base, guestCheckedInAt: null })
  assert.deepEqual(g, { ok: true, admit: 1, inAfter: 1 })
  assert.equal(guestInMessage('Atul', 'Omkar', 1, 2), 'Atul, guest of Omkar. 1 of 2 in.')
  assert.deepEqual(buyerDoorDecision({ ...base, guestsIn: 1 }), { ok: true, admit: 1, inAfter: 2 })
})

test('door FIX-1: together - buyer scan, then guest checked in from the list', () => {
  const b = buyerDoorDecision(base)
  assert.ok(b.ok)
  const g = guestDoorDecision({ ...base, bookingCheckedInAt: at, guestCheckedInAt: null })
  assert.equal(g.ok && g.inAfter, 2)
})

test('door FIX-1: 3 seats, 1 guest - buyer brings 1 unnamed person', () => {
  const s = { ...base, seats: 3 }
  assert.deepEqual(buyerDoorDecision(s), { ok: true, admit: 2, inAfter: 2 })
  const g = guestDoorDecision({ ...s, bookingCheckedInAt: at, guestCheckedInAt: null })
  assert.deepEqual(g, { ok: true, admit: 1, inAfter: 3 })
  // no guests at all: buyer admits every seat
  assert.deepEqual(buyerDoorDecision({ ...s, acceptedGuests: 0 }), { ok: true, admit: 3, inAfter: 3 })
})

test('door FIX-1: re-scan of each QR shows the time, never more than seats', () => {
  assert.equal(alreadyInMessage(at), 'Already checked in at 6:05 pm.')
  const b = buyerDoorDecision({ ...base, bookingCheckedInAt: at })
  assert.equal(!b.ok && b.reason, 'ALREADY_CHECKED_IN')
  assert.equal(!b.ok && b.message, 'Already checked in at 6:05 pm.')
  const g = guestDoorDecision({ ...base, bookingCheckedInAt: at, guestsIn: 1, guestCheckedInAt: at })
  assert.equal(!g.ok && g.message, 'Already checked in at 6:05 pm.')
  // inconsistent data (more accepted than free seats): still capped at seats
  const over = guestDoorDecision({ ...base, seats: 2, acceptedGuests: 1, guestsIn: 0, bookingCheckedInAt: at, guestCheckedInAt: null })
  assert.ok(over.ok)
  const full = guestDoorDecision({ ...base, seats: 2, acceptedGuests: 0, guestsIn: 0, bookingCheckedInAt: at, guestCheckedInAt: null })
  assert.equal(!full.ok && full.reason, 'FULL')
})

test('door FIX-1: counts - checked-in buyer is 1 + free seats, each guest separately', () => {
  assert.equal(peopleIn({ seats: 2, bookingCheckedIn: true, acceptedGuests: 1, guestsIn: 0 }), 1)
  assert.equal(peopleIn({ seats: 2, bookingCheckedIn: true, acceptedGuests: 1, guestsIn: 1 }), 2)
  assert.equal(peopleIn({ seats: 3, bookingCheckedIn: true, acceptedGuests: 1, guestsIn: 0 }), 2)
  assert.equal(peopleIn({ seats: 3, bookingCheckedIn: false, acceptedGuests: 2, guestsIn: 2 }), 2)
  assert.equal(peopleIn({ seats: 3, bookingCheckedIn: true, acceptedGuests: 0, guestsIn: 0 }), 3)
})

test('door FIX-1: no tag added or accepted once the buyer is in', () => {
  assert.equal(guestChangeBlocked(null), null)
  assert.equal(guestChangeBlocked(at), TAG_AFTER_CHECKIN_MESSAGE)
})

test('door: cancelled/refunded rejects both QRs', () => {
  for (const s of ['CANCELLED', 'REFUNDED']) {
    const b = buyerDoorDecision({ ...base, bookingStatus: s })
    const g = guestDoorDecision({ ...base, bookingStatus: s, guestCheckedInAt: null })
    assert.equal(!b.ok && b.message, CANCELLED_DO_NOT_ADMIT)
    assert.equal(!g.ok && g.message, CANCELLED_DO_NOT_ADMIT)
  }
})

test('tagging box: hidden on 1-seat bookings and once every extra seat is tagged', () => {
  assert.equal(showTaggingBox(1, 0), false)
  assert.equal(showTaggingBox(2, 0), true)
  assert.equal(showTaggingBox(2, 1), false)
  assert.equal(showTaggingBox(3, 1), true)
})

console.log(`\n${passed} passed`)
