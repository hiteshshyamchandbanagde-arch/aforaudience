// BUG-2609-076 part 5 - "You're one of N people supporting..." counts
// distinct bookers, not seats. Run with tsx:
//
//   npx tsx scripts/supporter-count.test.ts
//
// The bug: getSupporterCount summed seats, so a single person booking 4
// seats read "You're one of 4 people supporting...". On origin/qa
// distinctSupporters does not exist, so this fails there.
import assert from 'node:assert/strict'
import { distinctSupporters } from '../src/lib/event-occupancy'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-18T12:00:00Z')
const future = new Date('2026-12-18T12:10:00Z')
const past = new Date('2026-12-18T11:50:00Z')

test('no bookings: zero supporters', () => {
  assert.equal(distinctSupporters([], now), 0)
})

test('one person with two bookings counts once', () => {
  assert.equal(
    distinctSupporters([
      { userId: 'u1', status: 'CONFIRMED' },
      { userId: 'u1', status: 'CONFIRMED' },
    ], now),
    1,
  )
})

test('distinct users each count once', () => {
  assert.equal(
    distinctSupporters([
      { userId: 'u1', status: 'CONFIRMED' },
      { userId: 'u2', status: 'PENDING', expiresAt: future },
      { userId: 'u3', status: 'PENDING', expiresAt: null },
    ], now),
    3,
  )
})

test('expired PENDING and cancelled bookings do not count', () => {
  assert.equal(
    distinctSupporters([
      { userId: 'u1', status: 'PENDING', expiresAt: past },
      { userId: 'u2', status: 'CANCELLED' },
      { userId: 'u3', status: 'CONFIRMED' },
    ], now),
    1,
  )
})

test('a user whose only live booking is the confirmed one still counts once', () => {
  assert.equal(
    distinctSupporters([
      { userId: 'u1', status: 'PENDING', expiresAt: past },
      { userId: 'u1', status: 'CONFIRMED' },
    ], now),
    1,
  )
})

test('ISO-string expiresAt is accepted', () => {
  assert.equal(distinctSupporters([{ userId: 'u1', status: 'PENDING', expiresAt: future.toISOString() }], now), 1)
})

console.log(`\n${passed} passed`)
