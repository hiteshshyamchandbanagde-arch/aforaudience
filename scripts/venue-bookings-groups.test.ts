// BUG-2612-043 - self-tests for src/lib/venue-bookings-groups.ts. Run with tsx:
//
//   npx tsx scripts/venue-bookings-groups.test.ts
import assert from 'node:assert/strict'
import { groupVenueBookings } from '../src/lib/venue-bookings-groups'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

// 22 Dec 2026, 10:00 IST.
const now = new Date('2026-12-22T04:30:00Z')
const b = (id: string, fromDate: string, status: string, directPayStatus: string | null = null) => ({ id, fromDate, status, directPayStatus })

test('future CONFIRMED booking is Upcoming, not Past', () => {
  const g = groupVenueBookings([b('a', '2026-12-27T00:00:00Z', 'CONFIRMED')], now)
  assert.deepEqual(g.upcoming.map((x) => x.id), ['a'])
  assert.equal(g.past.length, 0)
})

test('a booking today (IST) is Upcoming', () => {
  const g = groupVenueBookings([b('a', '2026-12-21T19:00:00Z', 'CONFIRMED')], now) // 22 Dec 00:30 IST
  assert.deepEqual(g.upcoming.map((x) => x.id), ['a'])
})

test('yesterday (IST) CONFIRMED is Past', () => {
  const g = groupVenueBookings([b('a', '2026-12-21T10:00:00Z', 'CONFIRMED')], now)
  assert.deepEqual(g.past.map((x) => x.id), ['a'])
})

test('future CANCELLED / REFUNDED / EXPIRED are Past', () => {
  const g = groupVenueBookings([b('a', '2027-01-05T00:00:00Z', 'CANCELLED'), b('r', '2027-01-05T00:00:00Z', 'REFUNDED'), b('e', '2027-01-05T00:00:00Z', 'EXPIRED')], now)
  assert.equal(g.upcoming.length, 0)
  assert.deepEqual(g.past.map((x) => x.id).sort(), ['a', 'e', 'r'])
})

test('direct-payment bookings go only to the direct-pay panel (never listed twice)', () => {
  const g = groupVenueBookings([b('d', '2026-12-27T00:00:00Z', 'CONFIRMED', 'CONFIRMED'), b('p', '2026-12-27T00:00:00Z', 'PENDING', 'AWAITING_PAYMENT')], now)
  assert.deepEqual(g.directPay.map((x) => x.id), ['d', 'p'])
  assert.equal(g.upcoming.length + g.past.length + g.pending.length, 0)
})

test('PENDING request without direct pay is pending only', () => {
  const g = groupVenueBookings([b('p', '2026-12-27T00:00:00Z', 'PENDING')], now)
  assert.deepEqual(g.pending.map((x) => x.id), ['p'])
})

test('every booking lands in exactly one group', () => {
  const list = [
    b('1', '2026-12-27T00:00:00Z', 'CONFIRMED'),
    b('2', '2026-11-01T00:00:00Z', 'CONFIRMED'),
    b('3', '2026-12-30T00:00:00Z', 'PENDING'),
    b('4', '2026-12-30T00:00:00Z', 'CONFIRMED', 'PAID_MARKED'),
    b('5', '2027-02-01T00:00:00Z', 'CANCELLED'),
  ]
  const g = groupVenueBookings(list, now)
  const all = [...g.pending, ...g.directPay, ...g.upcoming, ...g.past].map((x) => x.id).sort()
  assert.deepEqual(all, ['1', '2', '3', '4', '5'])
})

test('Upcoming soonest first, Past most recent first', () => {
  const g = groupVenueBookings([
    b('late', '2027-01-10T00:00:00Z', 'CONFIRMED'), b('soon', '2026-12-24T00:00:00Z', 'CONFIRMED'),
    b('old', '2026-10-01T00:00:00Z', 'CONFIRMED'), b('recent', '2026-12-01T00:00:00Z', 'CONFIRMED'),
  ], now)
  assert.deepEqual(g.upcoming.map((x) => x.id), ['soon', 'late'])
  assert.deepEqual(g.past.map((x) => x.id), ['recent', 'old'])
})

console.log(`\n${passed} passed`)
