// GEN-2612-006 - self-tests for src/lib/sales-split.ts (Collected vs Due
// at entry on organiser Sales).
//
//   npx tsx scripts/sales-split.test.ts
import assert from 'node:assert/strict'
import { splitSales } from '../src/lib/sales-split'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const b = (over: Record<string, unknown>) => ({
  status: 'CONFIRMED',
  paymentMethod: 'RAZORPAY',
  attendance: 'RESERVED',
  subtotalAmount: 500,
  bookingFeeAmount: 20,
  ...over,
}) as any

test('online confirmed → collected (subtotal + fee)', () => {
  assert.deepEqual(splitSales([b({})]), { collected: 520, dueAtEntry: 0, noShow: 0, expectedTotal: 520, hasAtEntry: false })
})

test('AT_ENTRY reserved → due at entry', () => {
  assert.deepEqual(splitSales([b({ paymentMethod: 'AT_ENTRY', bookingFeeAmount: 0 })]), { collected: 0, dueAtEntry: 500, noShow: 0, expectedTotal: 500, hasAtEntry: true })
})

test('AT_ENTRY attended → collected (checked in = paid at door)', () => {
  assert.deepEqual(splitSales([b({ paymentMethod: 'AT_ENTRY', attendance: 'ATTENDED', bookingFeeAmount: 0 })]), { collected: 500, dueAtEntry: 0, noShow: 0, expectedTotal: 500, hasAtEntry: true })
})

test('AT_ENTRY no-show → noShow only, not in expected total', () => {
  assert.deepEqual(splitSales([b({ paymentMethod: 'AT_ENTRY', attendance: 'NO_SHOW', bookingFeeAmount: 0 })]), { collected: 0, dueAtEntry: 0, noShow: 500, expectedTotal: 0, hasAtEntry: true })
})

test('PENDING / CANCELLED / REFUNDED → nothing', () => {
  for (const status of ['PENDING', 'CANCELLED', 'REFUNDED']) {
    assert.deepEqual(splitSales([b({ status }), b({ status, paymentMethod: 'AT_ENTRY' })]), { collected: 0, dueAtEntry: 0, noShow: 0, expectedTotal: 0, hasAtEntry: false })
  }
})

test('free ₹0 booking → no effect on totals', () => {
  const r = splitSales([b({ paymentMethod: 'NONE', subtotalAmount: 0, bookingFeeAmount: 0 }), b({})])
  assert.equal(r.collected, 520)
  assert.equal(r.expectedTotal, 520)
})

test('mixed: online + due + attended + no-show', () => {
  const r = splitSales([
    b({}),
    b({ paymentMethod: 'AT_ENTRY', subtotalAmount: 300, bookingFeeAmount: 0 }),
    b({ paymentMethod: 'AT_ENTRY', attendance: 'ATTENDED', subtotalAmount: 200, bookingFeeAmount: 0 }),
    b({ paymentMethod: 'AT_ENTRY', attendance: 'NO_SHOW', subtotalAmount: 100, bookingFeeAmount: 0 }),
  ])
  assert.deepEqual(r, { collected: 720, dueAtEntry: 300, noShow: 100, expectedTotal: 1020, hasAtEntry: true })
})

test('empty list → zeros', () => {
  assert.deepEqual(splitSales([]), { collected: 0, dueAtEntry: 0, noShow: 0, expectedTotal: 0, hasAtEntry: false })
})

console.log(`\n${passed} passed`)
