// Batch 3 item 1 (decided 23 Dec 2026) - self-tests for src/lib/venue-edit-lock.ts:
// editing date / start / end / venue after the venue owner accepted, per
// state, plus the PATCH wiring (409 before any write). Fails on origin/qa:
// the rule file does not exist there.
//   npx tsx scripts/venue-edit-lock.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  bookingLockState,
  venueEditLockState,
  changedScheduleFields,
  venueEditDecision,
  VENUE_PAID_LOCKED,
  VENUE_PAID_LOCKED_MESSAGE,
} from '../src/lib/venue-edit-lock'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('states: request not answered / none = open; accepted not paid; paid (confirmed, marked paid, paid online)', () => {
  assert.equal(venueEditLockState([]), 'open')
  assert.equal(venueEditLockState(null), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: null }), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }), 'accepted_unpaid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', onlinePaidAt: new Date() }), 'paid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'PAID_MARKED' }), 'paid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'CONFIRMED' }), 'paid')
  assert.equal(bookingLockState({ status: 'CONFIRMED', directPayStatus: null }), 'paid')
  assert.equal(bookingLockState({ status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }), 'paid')
})

test('a cancelled / declined / expired booking never locks (owner cancelled after paying included)', () => {
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: 'CONFIRMED', cancelledBy: 'VENUE_OWNER', confirmedAt: new Date() }), 'open')
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: null, cancelledBy: 'VENUE_OWNER' }), 'open')
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: 'EXPIRED' }), 'open')
  assert.equal(bookingLockState({ status: 'REFUNDED', directPayStatus: 'CONFIRMED' }), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'CANCELLED' }), 'open')
  // online refund running on an unpaid step: cancelled, not locked
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', onlineRefundStatus: 'PENDING' }), 'open')
})

test('event state = strongest of its bookings', () => {
  assert.equal(venueEditLockState([{ status: 'CANCELLED', directPayStatus: 'CONFIRMED' }, { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }]), 'accepted_unpaid')
  assert.equal(venueEditLockState([{ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }, { status: 'CONFIRMED' }]), 'paid')
})

const cur = { date: new Date('2026-12-30T00:00:00.000Z'), startTime: '19:00', endTime: '21:00', venueId: 'v1' }

test('re-sent unchanged values are not a change (date as ISO or day string, same times, same venue)', () => {
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-30', startTime: '19:00', endTime: '21:00', nextVenueId: 'v1' }), [])
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-30T00:00:00.000Z' }), [])
  assert.deepEqual(changedScheduleFields(cur, {}), [])
  assert.deepEqual(changedScheduleFields(cur, { date: '', startTime: '' }), [])
})

test('real changes are named', () => {
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-31' }), ['date'])
  assert.deepEqual(changedScheduleFields(cur, { startTime: '19:30' }), ['startTime'])
  assert.deepEqual(changedScheduleFields(cur, { endTime: '22:00' }), ['endTime'])
  assert.deepEqual(changedScheduleFields(cur, { nextVenueId: 'v2' }), ['venue'])
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-31', startTime: '20:00', endTime: '22:00', nextVenueId: 'v2' }), ['date', 'startTime', 'endTime', 'venue'])
})

test('decision per state', () => {
  assert.deepEqual(venueEditDecision('open', ['date'], false), { kind: 'ok' })
  assert.deepEqual(venueEditDecision('paid', [], false), { kind: 'ok' }, 'other fields stay editable')
  assert.deepEqual(venueEditDecision('accepted_unpaid', [], false), { kind: 'ok' })
  const locked = venueEditDecision('paid', ['startTime'], true)
  assert.equal(locked.kind, 'locked')
  if (locked.kind === 'locked') {
    assert.equal(locked.status, 409)
    assert.equal(locked.body.code, VENUE_PAID_LOCKED)
    assert.equal(locked.body.error, VENUE_PAID_LOCKED_MESSAGE)
    assert.deepEqual(locked.body.fields, ['startTime'])
  }
  assert.deepEqual(venueEditDecision('accepted_unpaid', ['date'], false), { kind: 'confirm', fields: ['date'] })
  assert.deepEqual(venueEditDecision('accepted_unpaid', ['date'], true), { kind: 'reapprove', fields: ['date'] })
})

test('PATCH /api/events/[id]: the paid lock answers 409 before any write', () => {
  const src = readFileSync(new URL('../src/app/api/events/[id]/route.ts', import.meta.url), 'utf8')
  const patch = src.slice(src.indexOf('export async function PATCH'))
  const lock = patch.indexOf("venueLock.kind === 'locked'")
  assert.ok(lock > 0, 'lock check present')
  for (const write of ['prisma.$transaction(', '.update(', '.updateMany(', '.create(', '.delete(']) {
    const at = patch.indexOf(write)
    if (at >= 0) assert.ok(lock < at, `lock before the first ${write}`)
  }
})

console.log(`\n${passed} passed`)
