// BUG-2612-011 - self-tests for src/lib/checkin-counts.ts (door counts in
// people, not tickets).
//
//   npx tsx scripts/checkin-counts.test.ts
import assert from 'node:assert/strict'
import { attendancePeople, bookingPeople, bookingPeopleCheckedIn, checkinCounts } from '../src/lib/checkin-counts'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const at = '2026-12-14T13:00:00.000Z'

test('people on a booking = sum of seat quantities', () => {
  assert.equal(bookingPeople({ General: 3 }), 3)
  assert.equal(bookingPeople({ Gold: 2, Silver: 1, Bronze: 0 }), 3)
  assert.equal(bookingPeople({ General: '4' }), 4)
})

test('a booking is at least 1 person (empty / bad seats)', () => {
  assert.equal(bookingPeople({}), 1)
  assert.equal(bookingPeople(null), 1)
  assert.equal(bookingPeople({ General: -2 }), 1)
})

test('Hitesh 14 Dec: 3 tickets of 3 seats all in → 9 of 9 people, 3 tickets', () => {
  const b = [1, 2, 3].map(() => ({ seats: { General: 3 }, checkedInAt: at }))
  assert.deepEqual(checkinCounts(b), { tickets: 3, checkedInTickets: 3, people: 9, checkedInPeople: 9 })
})

test('partly in: checked-in bookings count all their seats', () => {
  const b = [
    { seats: { General: 2 }, checkedInAt: at },
    { seats: { General: 4 }, checkedInAt: null },
  ]
  assert.deepEqual(checkinCounts(b), { tickets: 2, checkedInTickets: 1, people: 6, checkedInPeople: 2 })
})

test('a companion checked in before the booker counts 1, capped at the seats', () => {
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 3 }, checkedInAt: null, companions: [{ checkedInAt: at }, { checkedInAt: null }] }), 1)
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 1 }, checkedInAt: null, companions: [{ checkedInAt: at }, { checkedInAt: at }] }), 1)
  // Booker in: all seats, companions not double-counted.
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 3 }, checkedInAt: at, companions: [{ checkedInAt: at }] }), 3)
})

test('B3 FIX-1: a checked-in buyer is 1 + free seats; an accepted guest not yet in is not counted', () => {
  // 2 seats, Atul accepted, only Omkar scanned: 1 of 2 in.
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 2 }, checkedInAt: at, companions: [{ checkedInAt: null }] }), 1)
  // Atul arrives: 2 of 2.
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 2 }, checkedInAt: at, companions: [{ checkedInAt: at }] }), 2)
  // 3 seats, 1 guest not in: buyer + 1 unnamed = 2.
  assert.equal(bookingPeopleCheckedIn({ seats: { General: 3 }, checkedInAt: at, companions: [{ checkedInAt: null }] }), 2)
  assert.deepEqual(
    checkinCounts([{ seats: { General: 2 }, checkedInAt: at, companions: [{ checkedInAt: null }] }]),
    { tickets: 1, checkedInTickets: 1, people: 2, checkedInPeople: 1 },
  )
})

test('B3 FIX-1: attendee list - an accepted guest not yet in stays reserved', () => {
  assert.deepEqual(
    attendancePeople([{ seats: { General: 2 }, checkedInAt: at, attendance: 'ATTENDED', companions: [{ checkedInAt: null }] }]),
    { reserved: 1, attended: 1, noShow: 0, released: 0 },
  )
  assert.deepEqual(
    attendancePeople([{ seats: { General: 2 }, checkedInAt: at, attendance: 'ATTENDED', companions: [{ checkedInAt: at }] }]),
    { reserved: 0, attended: 2, noShow: 0, released: 0 },
  )
})

test('no bookings → zeros', () => {
  assert.deepEqual(checkinCounts([]), { tickets: 0, checkedInTickets: 0, people: 0, checkedInPeople: 0 })
})

test('Reserved / Attended / No-show in people', () => {
  const b = [
    { seats: { General: 2 }, checkedInAt: at, attendance: 'ATTENDED' },
    { seats: { General: 1 }, checkedInAt: null, attendance: 'NO_SHOW' },
    { seats: { General: 3 }, checkedInAt: null, attendance: 'RESERVED' },
  ]
  assert.deepEqual(attendancePeople(b), { reserved: 3, attended: 2, noShow: 1, released: 0 })
})

console.log(`\n${passed} passed`)
