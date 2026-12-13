// BUG-2612-004 - self-tests for src/lib/venue-revenue-tiles.ts. Run with tsx:
//
//   npx tsx scripts/venue-revenue-tiles.test.ts
import assert from 'node:assert/strict'
import { venueRevenueTiles, isPendingRequest, isAwaitingDirectPayment } from '../src/lib/venue-revenue-tiles'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-13T06:00:00Z')

test('confirmed direct-pay booking counts in Total and This month', () => {
  const t = venueRevenueTiles([{ fromDate: '2026-12-20T14:00:00Z', amount: 5000, status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }], now)
  assert.deepEqual(t, { thisMonthRevenue: 5000, totalRevenue: 5000, pendingValue: 0 })
})

test('This month uses the IST month of fromDate (UTC 30 Nov 20:00 = 1 Dec IST)', () => {
  const t = venueRevenueTiles([{ fromDate: '2026-11-30T20:00:00Z', amount: 1000, status: 'CONFIRMED' }], now)
  assert.equal(t.thisMonthRevenue, 1000)
  const prev = venueRevenueTiles([{ fromDate: '2026-11-30T18:00:00Z', amount: 1000, status: 'CONFIRMED' }], now)
  assert.equal(prev.thisMonthRevenue, 0)
  assert.equal(prev.totalRevenue, 1000)
})

test('accepted cash-only booking (AWAITING_PAYMENT) counts in Pending value', () => {
  const t = venueRevenueTiles([{ fromDate: '2026-12-20', amount: 3000, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }], now)
  assert.deepEqual(t, { thisMonthRevenue: 0, totalRevenue: 0, pendingValue: 3000 })
})

test('PAID_MARKED counts in Pending value too', () => {
  assert.equal(venueRevenueTiles([{ fromDate: '2026-12-20', amount: 700, status: 'PENDING', directPayStatus: 'PAID_MARKED' }], now).pendingValue, 700)
})

test('plain pending request counts in Pending value', () => {
  assert.equal(venueRevenueTiles([{ fromDate: '2026-12-20', amount: 400, status: 'PENDING' }], now).pendingValue, 400)
})

test('cancelled / refunded count nowhere', () => {
  const t = venueRevenueTiles([
    { fromDate: '2026-12-20', amount: 900, status: 'CANCELLED', directPayStatus: 'CANCELLED' },
    { fromDate: '2026-12-20', amount: 800, status: 'CANCELLED' },
    { fromDate: '2026-12-20', amount: 600, status: 'REFUNDED' },
  ], now)
  assert.deepEqual(t, { thisMonthRevenue: 0, totalRevenue: 0, pendingValue: 0 })
})

test('awaiting-payment rows stay out of the accept/reject list', () => {
  const b = { fromDate: '2026-12-20', amount: 1, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }
  assert.equal(isPendingRequest(b), false)
  assert.equal(isAwaitingDirectPayment(b), true)
  assert.equal(isPendingRequest({ ...b, directPayStatus: null }), true)
})

test('mixed list sums each tile', () => {
  const t = venueRevenueTiles([
    { fromDate: '2026-12-05', amount: 100, status: 'CONFIRMED' },
    { fromDate: '2026-10-05', amount: 200, status: 'CONFIRMED' },
    { fromDate: '2026-12-20', amount: 40, status: 'PENDING' },
    { fromDate: '2026-12-21', amount: 50, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' },
  ], now)
  assert.deepEqual(t, { thisMonthRevenue: 100, totalRevenue: 300, pendingValue: 90 })
})

console.log(`\n${passed} venue-revenue-tiles self-tests passed`)
