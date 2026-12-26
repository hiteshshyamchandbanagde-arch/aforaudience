// B4 (23 Dec 2026) - self-tests for src/lib/venue-change-refund.ts.
//   npx tsx scripts/venue-change-refund.test.ts
import assert from 'node:assert/strict'
import { venueChangeRefundAmount, venueChangeRefundOffer, venueMovedRow } from '../src/lib/venue-change-refund'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const H = 60 * 60 * 1000
const NOW = new Date('2026-12-23T12:00:00Z')
const BOUGHT = '2026-12-01T10:00:00Z'
const LOST = { status: 'CANCELLED', confirmedAt: '2026-11-20T10:00:00Z', venueId: 'v1' }
const NEW_VENUE = { status: 'CONFIRMED', confirmedAt: '2026-12-20T10:00:00Z', venueId: 'v2' }
const base = { bookingStatus: 'CONFIRMED', bookingCreatedAt: BOUGHT, now: NOW }
const at = (hours: number) => new Date(NOW.getTime() + hours * H)

test('venue lost: offer open, any time before the show (even 1 minute)', () => {
  assert.deepEqual(venueChangeRefundOffer({ ...base, venueBookings: [LOST], eventStart: at(240) }), { open: true, kind: 'venue_lost' })
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [LOST], eventStart: at(1 / 60) }).open, true)
})

test('venue lost: closed once the show starts, and for a non-CONFIRMED ticket', () => {
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [LOST], eventStart: at(0) }).open, false)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [LOST], eventStart: at(-1) }).open, false)
  for (const s of ['PENDING', 'CANCELLED', 'REFUNDED']) {
    assert.equal(venueChangeRefundOffer({ ...base, bookingStatus: s, venueBookings: [LOST], eventStart: at(240) }).open, false, s)
  }
})

test('never had a confirmed venue booking: no offer', () => {
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [], eventStart: at(240) }).open, false)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [{ status: 'CANCELLED', confirmedAt: null, venueId: 'v1' }], eventStart: at(240) }).open, false)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [{ status: 'CONFIRMED', confirmedAt: BOUGHT, venueId: 'v1' }], eventStart: at(240) }).open, false)
})

test('moved to another venue (confirmed well before): open until exactly 24 h before', () => {
  const rows = [LOST, NEW_VENUE]
  assert.deepEqual(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: at(240) }), { open: true, kind: 'venue_moved' })
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: at(24.01) }).open, true)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: at(24) }).open, false)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: at(23.99) }).open, false)
})

// Batch 4 C (25 Dec 2026): the same window as a schedule change, counted
// from when the NEW venue was confirmed (it closed hard at 24 h before).
test('moved, new venue confirmed 47:59 h before the start: open until the start', () => {
  const start = at(10) // 10 h left
  const confirmed = new Date(start.getTime() - (47 * H + 59 * 60 * 1000)).toISOString()
  const rows = [LOST, { ...NEW_VENUE, confirmedAt: confirmed }]
  assert.deepEqual(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: start }), { open: true, kind: 'venue_moved' })
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: start, now: start }).open, false)
})

test('moved, new venue confirmed 48:01 h before the start: closed inside the last 24 h', () => {
  const start = at(10)
  const confirmed = new Date(start.getTime() - (48 * H + 60 * 1000)).toISOString()
  const rows = [LOST, { ...NEW_VENUE, confirmedAt: confirmed }]
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: start }).open, false)
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: rows, eventStart: start, now: new Date(start.getTime() - 24 * H - 1) }).open, true)
})

test('moved: a ticket bought after the move gets no offer (it was sold at the new venue)', () => {
  assert.equal(venueChangeRefundOffer({ ...base, bookingCreatedAt: '2026-12-21T10:00:00Z', venueBookings: [LOST, NEW_VENUE], eventStart: at(240) }).open, false)
})

test('moved back to the same venue is not a move', () => {
  assert.equal(venueChangeRefundOffer({ ...base, venueBookings: [LOST, { ...NEW_VENUE, venueId: 'v1' }], eventStart: at(240) }).open, false)
})

test('full refund amount includes the fee; free and pay-at-entry refund nothing', () => {
  assert.equal(venueChangeRefundAmount({ totalAmount: 1020, paymentMethod: 'ONLINE' }), 1020)
  assert.equal(venueChangeRefundAmount({ totalAmount: 0 }), 0)
  assert.equal(venueChangeRefundAmount({ totalAmount: 300, paymentMethod: 'AT_ENTRY' }), 0)
})

// Batch 4 C2 item 4 - moved twice: the window counts from the venue
// confirmed LAST (the first matching row in table order set it before).
test('moved twice: the window counts from the venue confirmed last, whatever the row order', () => {
  const start = at(10) // 10 h left
  const early = { ...NEW_VENUE, venueId: 'v2', confirmedAt: new Date(start.getTime() - 100 * H).toISOString() }
  const late = { ...NEW_VENUE, venueId: 'v3', confirmedAt: new Date(start.getTime() - 20 * H).toISOString() }
  // Confirmed 20 h before the start: open until the start (the older move alone would close at 24 h before).
  assert.deepEqual(venueChangeRefundOffer({ ...base, venueBookings: [LOST, early, late], eventStart: start }), { open: true, kind: 'venue_moved' })
  assert.deepEqual(venueChangeRefundOffer({ ...base, venueBookings: [LOST, late, early], eventStart: start }), { open: true, kind: 'venue_moved' })
  assert.equal(venueMovedRow([LOST, early, late], BOUGHT)?.venueId, 'v3')
  assert.equal(venueMovedRow([LOST, late, early], BOUGHT)?.venueId, 'v3')
  assert.equal(venueMovedRow([LOST], BOUGHT), null)
})

console.log(`\n${passed} passed.`)
