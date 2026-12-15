// BUG-2612-010 - per-person seat rule self-tests for src/lib/seat-rule.ts.
// Run with tsx:
//
//   npx tsx scripts/seat-rule.test.ts
//
// Hitesh, 14 Dec 2026: maxSeatsPerBooking (4) is per person per event and a
// +1 pledge counts as the supporter's own seat; one person = one ticket.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  canAddToBooking,
  mergeSeatMaps,
  personSeatCapError,
  personSeatsHeld,
  plusOneSeatCost,
  remainingForPerson,
} from '../src/lib/seat-rule'
import { payAtEntrySeatCapError } from '../src/lib/pay-at-entry'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-14T12:00:00Z')
const future = new Date('2026-12-14T12:10:00Z')
const past = new Date('2026-12-14T11:50:00Z')
const event = { maxSeatsPerBooking: 4 }
const BANDU = 'u-bandu'
const TINGU = 'u-tingu'

test('+1 only -> held 1, remaining 3', () => {
  const bookings = [{ id: 'b1', userId: BANDU, status: 'CONFIRMED', expiresAt: null, seats: { General: 1 } }]
  const plusOnes = [{ userId: BANDU, bookingId: 'b1' }]
  const held = personSeatsHeld(BANDU, bookings, plusOnes, now)
  assert.equal(held, 1)
  assert.equal(remainingForPerson(event, held), 3)
})

test('legacy +1 comp booking with seats {} still counts as 1', () => {
  const bookings = [{ id: 'b1', userId: BANDU, status: 'CONFIRMED', expiresAt: null, seats: {} }]
  assert.equal(personSeatsHeld(BANDU, bookings, [{ userId: BANDU, bookingId: 'b1' }], now), 1)
  assert.equal(personSeatsHeld(BANDU, [{ ...bookings[0], plusOnes: 1 }], [], now), 1)
})

test('4 seats + later +1 -> held 4 (pledge on an existing booking adds no seat), remaining 0', () => {
  const bookings = [{ id: 'b1', userId: BANDU, status: 'CONFIRMED', expiresAt: null, seats: { General: 4 } }]
  const held = personSeatsHeld(BANDU, bookings, [{ userId: BANDU, bookingId: 'b1' }], now)
  assert.equal(held, 4)
  assert.equal(remainingForPerson(event, held), 0)
  assert.equal(plusOneSeatCost(true), 0)
  assert.equal(plusOneSeatCost(false), 1)
})

test('cancelled / expired bookings ignored; unexpired PENDING counts', () => {
  const bookings = [
    { id: 'b1', userId: BANDU, status: 'CANCELLED', expiresAt: null, seats: { General: 4 } },
    { id: 'b2', userId: BANDU, status: 'PENDING', expiresAt: past, seats: { General: 2 } },
    { id: 'b3', userId: BANDU, status: 'PENDING', expiresAt: future, seats: { General: 2 } },
    { id: 'b4', userId: BANDU, status: 'REFUNDED', expiresAt: null, seats: {}, plusOnes: 1 },
  ]
  assert.equal(personSeatsHeld(BANDU, bookings, [], now), 2)
})

test("other people's bookings don't count toward my cap", () => {
  const bookings = [
    { id: 'b1', userId: TINGU, status: 'CONFIRMED', expiresAt: null, seats: { General: 4 } },
    { id: 'b2', userId: BANDU, status: 'CONFIRMED', expiresAt: null, seats: { General: 1 } },
  ]
  assert.equal(personSeatsHeld(BANDU, bookings, [{ userId: BANDU, bookingId: 'b2' }], now), 1)
  assert.equal(personSeatsHeld(TINGU, bookings, [], now), 4)
})

test('cap 4 -> 5th seat refused with the held/remaining message', () => {
  assert.equal(personSeatCapError(event, 1, 3), null)
  assert.equal(
    personSeatCapError(event, 1, 4),
    'You already hold 1 seat for this show — you can add up to 3 more.'
  )
  assert.equal(
    personSeatCapError(event, 4, 1),
    'You already hold 4 seats for this show — you can add up to 0 more.'
  )
  assert.equal(personSeatCapError(event, 0, 4), null)
  assert.match(personSeatCapError(event, 0, 5) || '', /Max 4 seats per person/)
})

test('separate bookings across sections add up for the cap', () => {
  const bookings = [
    { id: 'b1', userId: BANDU, status: 'CONFIRMED', expiresAt: null, seats: { Front: 2, Back: 1 } },
    { id: 'b2', userId: BANDU, status: 'PENDING', expiresAt: null, seats: { Back: 1 } },
  ]
  const held = personSeatsHeld(BANDU, bookings, [], now)
  assert.equal(held, 4)
  assert.notEqual(personSeatCapError(event, held, 1), null)
})

test('one ticket per person: pay-at-entry / free / comp bookings take more seats, ONLINE stays separate', () => {
  assert.equal(canAddToBooking({ status: 'CONFIRMED', paymentMethod: 'AT_ENTRY' }), true)
  assert.equal(canAddToBooking({ status: 'CONFIRMED', paymentMethod: 'NONE' }), true)
  assert.equal(canAddToBooking({ status: 'CONFIRMED', paymentMethod: 'ONLINE' }), false)
  assert.equal(canAddToBooking({ status: 'PENDING', paymentMethod: 'NONE' }), false)
})

test('merged seat map: +1 General 1 + 3 more -> General 4', () => {
  assert.deepEqual(mergeSeatMaps({ General: 1 }, { General: 3 }), { General: 4 })
  assert.deepEqual(mergeSeatMaps({}, { General: 3 }), { General: 3 })
  assert.deepEqual(mergeSeatMaps({ Front: 1 }, { Back: 2, Front: '1', Junk: 0 }), { Front: 2, Back: 2 })
})

test('POST /api/bookings enforces the per-person cap and adds seats to the existing ticket', () => {
  const src = readFileSync(new URL('../src/app/api/bookings/route.ts', import.meta.url), 'utf8')
  assert.match(src, /personSeatsHeld\(/)
  assert.match(src, /personSeatCapError\(event, held, totalRequested\)/)
  assert.match(src, /payAtEntrySeatCapError\(event\.paymentMode, held \+ totalRequested\)/)
  assert.match(src, /canAddToBooking\(/)
  assert.match(src, /tx\.booking\.update\(\{\s*where: \{ id: addTo\.id \}/)
  assert.match(src, /deliveredAt: null/)
  assert.doesNotMatch(src, /seats per booking for this event/)
})

test('+1 pledge: attaches to an existing CONFIRMED booking (no seat), else a 1-seat booking under the per-person cap', () => {
  const src = readFileSync(new URL('../src/lib/plus-one.ts', import.meta.url), 'utf8')
  // BUG-2612-017: the lookup now runs inside confirmPlusOne's locked transaction (tx), same where-clause.
  assert.match(src, /tx\.booking\.findFirst\(\{\s*where: \{ userId, eventId: performance\.eventId, status: 'CONFIRMED' \}/)
  assert.match(src, /personSeatCapError\(performance\.event, mineHeld, plusOneSeatCost\(false\)\)/)
})

test('seat picker: max selectable = remaining for this person, "You already hold" line, key in every locale', () => {
  const page = readFileSync(new URL('../src/app/(public)/events/[id]/seats/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /remainingForMe: remainingForPerson\(\{ maxSeatsPerBooking \}, seatsHeldByMe\)/)
  const client = readFileSync(new URL('../src/app/(public)/events/[id]/seats/SeatSelectionClientPage.tsx', import.meta.url), 'utf8')
  assert.match(client, /const myMax = event\?\.remainingForMe/)
  assert.match(client, /maxSeatsPerBooking=\{myMax\}/)
  assert.match(client, /data-testid="seats-you-hold"/)
  for (const loc of ['en', 'hi', 'bn', 'de', 'es', 'fr', 'gu', 'kn', 'ml', 'mr', 'ta', 'te']) {
    const dict = readFileSync(new URL(`../src/lib/i18n/dictionaries/${loc}.ts`, import.meta.url), 'utf8')
    const m = dict.match(/seatsYouHold: "([^"]*)"/)
    assert.ok(m, `${loc}: seatsYouHold missing`)
    assert.ok(m[1].includes('{n}') && m[1].includes('{m}'), `${loc}: seatsYouHold needs {n} and {m}`)
  }
})

test('pay-at-entry 4-seat cap counts seats already held (one ticket can never exceed 4)', () => {
  assert.equal(payAtEntrySeatCapError('PAY_AT_ENTRY', 1 + 3), null)
  assert.notEqual(payAtEntrySeatCapError('PAY_AT_ENTRY', 1 + 4), null)
  assert.equal(payAtEntrySeatCapError('ONLINE', 1 + 4), null)
})

console.log(`\n${passed} passed`)
