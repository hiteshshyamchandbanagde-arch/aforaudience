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
  CANCELLED_DO_NOT_ADMIT, alreadyGoingMessage, buyWhileGuestMessage, seatCancelledPush,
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
  assert.equal(seatCancelledPush('Atul', 'Jazz Night', '24 Dec'), 'Atul cancelled your seat for Jazz Night, 24 Dec.')
  assert.equal(CANCELLED_DO_NOT_ADMIT, 'Do not admit. This ticket was cancelled and refunded.')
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

const base = { bookingStatus: 'CONFIRMED', seats: 2, bookingCheckedInAt: null, guestsIn: 0 }

test('door: guest QR first, then buyer QR admits only the remaining seats', () => {
  const g = guestDoorDecision({ ...base, guestCheckedInAt: null })
  assert.deepEqual(g, { ok: true, admit: 1, inAfter: 1 })
  assert.equal(guestInMessage('Omkar', 'Atul', 1, 2), 'Omkar, guest of Atul. 1 of 2 in.')
  const b = buyerDoorDecision({ ...base, guestsIn: 1 })
  assert.deepEqual(b, { ok: true, admit: 1, inAfter: 2 })
})

test('door: never more people than seats, whichever QR', () => {
  // buyer first admits all seats; a guest afterwards is refused
  assert.deepEqual(buyerDoorDecision(base), { ok: true, admit: 2, inAfter: 2 })
  const late = guestDoorDecision({ ...base, bookingCheckedInAt: new Date(), guestCheckedInAt: null })
  assert.equal(late.ok, false)
  if (!late.ok) assert.equal(late.reason, 'FULL')
  // all seats used by guests: buyer refused
  const full = buyerDoorDecision({ ...base, seats: 3, guestsIn: 3 })
  assert.equal(full.ok, false)
  // 3 seats, 2 guests in -> buyer admits 1
  const b = buyerDoorDecision({ ...base, seats: 3, guestsIn: 2 })
  assert.equal(b.ok && b.admit, 1)
})

test('door: scanned again shows the time', () => {
  const at = new Date('2026-12-24T12:35:00Z') // 18:05 IST
  assert.equal(alreadyInMessage(at), 'Already checked in at 18:05.')
  const g = guestDoorDecision({ ...base, guestsIn: 1, guestCheckedInAt: at })
  assert.equal(!g.ok && g.message, 'Already checked in at 18:05.')
  const b = buyerDoorDecision({ ...base, bookingCheckedInAt: at })
  assert.equal(!b.ok && b.message, 'Already checked in at 18:05.')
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
