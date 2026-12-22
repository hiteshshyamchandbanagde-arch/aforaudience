// BUG-2612-038 - self-tests for src/lib/venue-owner-action.ts. Run with tsx:
//
//   npx tsx scripts/venue-owner-action.test.ts
import assert from 'node:assert/strict'
import { needsOwnerAction, ownerActionCount } from '../src/lib/venue-owner-action'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = Date.parse('2026-12-22T10:00:00Z')
const later = '2026-12-23T10:00:00Z'
const earlier = '2026-12-21T10:00:00Z'

test('new request (PENDING, no direct pay) needs the owner', () => {
  assert.equal(needsOwnerAction({ status: 'PENDING', directPayStatus: null }, now), true)
})
test('accepted, waiting for the organiser to pay: not the owner', () => {
  assert.equal(needsOwnerAction({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', expiresAt: later }, now), false)
})
test('organiser marked paid, window open: needs the owner', () => {
  assert.equal(needsOwnerAction({ status: 'PENDING', directPayStatus: 'PAID_MARKED', expiresAt: later }, now), true)
})
test('marked paid but expired: no action', () => {
  assert.equal(needsOwnerAction({ status: 'PENDING', directPayStatus: 'PAID_MARKED', expiresAt: earlier }, now), false)
})
test('after "Confirm payment received" (CONFIRMED): badge clears', () => {
  assert.equal(needsOwnerAction({ status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }, now), false)
})
test('cancelled / confirmed plain bookings: no action', () => {
  assert.equal(needsOwnerAction({ status: 'CANCELLED' }, now), false)
  assert.equal(needsOwnerAction({ status: 'CONFIRMED' }, now), false)
})
test('count over a mixed list', () => {
  assert.equal(ownerActionCount([
    { status: 'PENDING' },
    { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', expiresAt: later },
    { status: 'PENDING', directPayStatus: 'PAID_MARKED', expiresAt: later },
    { status: 'CONFIRMED', directPayStatus: 'CONFIRMED' },
  ], now), 2)
})

console.log(`\n${passed} passed`)
