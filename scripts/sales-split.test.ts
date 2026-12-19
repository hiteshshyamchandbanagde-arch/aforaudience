// GEN-2612-006 - self-tests for src/lib/sales-split.ts (Collected vs Due
// at entry on organiser Sales).
//
//   npx tsx scripts/sales-split.test.ts
import assert from 'node:assert/strict'
import { splitSales, classifySale, saleAmount } from '../src/lib/sales-split'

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

// GEN-2612-006b - per-booking classifier used by By event rows and charts.
test('classifySale: online CONFIRMED → collected (any attendance)', () => {
  for (const attendance of ['RESERVED', 'ATTENDED', 'NO_SHOW', null]) {
    assert.equal(classifySale(b({ attendance })), 'collected')
  }
  assert.equal(classifySale(b({ paymentMethod: null })), 'collected')
})

test('classifySale: AT_ENTRY reserved/attended/no-show/null attendance', () => {
  assert.equal(classifySale(b({ paymentMethod: 'AT_ENTRY' })), 'due')
  assert.equal(classifySale(b({ paymentMethod: 'AT_ENTRY', attendance: 'ATTENDED' })), 'collected')
  assert.equal(classifySale(b({ paymentMethod: 'AT_ENTRY', attendance: 'NO_SHOW' })), 'noShow')
  assert.equal(classifySale(b({ paymentMethod: 'AT_ENTRY', attendance: null })), 'due')
})

test('classifySale: non-CONFIRMED → null', () => {
  for (const status of ['PENDING', 'CANCELLED', 'REFUNDED', 'EXPIRED']) {
    assert.equal(classifySale(b({ status })), null)
    assert.equal(classifySale(b({ status, paymentMethod: 'AT_ENTRY', attendance: 'ATTENDED' })), null)
  }
})

test('saleAmount = subtotal + fee, missing values as 0', () => {
  assert.equal(saleAmount(b({})), 520)
  assert.equal(saleAmount({ subtotalAmount: 0, bookingFeeAmount: 0 }), 0)
  assert.equal(saleAmount({ subtotalAmount: undefined as any, bookingFeeAmount: 15 }), 15)
})

test('per-event sums (via classifySale) equal the overall split', () => {
  const all = [
    { ...b({}), eventId: 'e1' },
    { ...b({ paymentMethod: 'AT_ENTRY', attendance: 'NO_SHOW', subtotalAmount: 1200, bookingFeeAmount: 0 }), eventId: 'e1' },
    { ...b({ paymentMethod: 'AT_ENTRY', attendance: 'ATTENDED', subtotalAmount: 450, bookingFeeAmount: 0 }), eventId: 'e2' },
    { ...b({ paymentMethod: 'AT_ENTRY', subtotalAmount: 300, bookingFeeAmount: 0 }), eventId: 'e2' },
    { ...b({ status: 'CANCELLED', subtotalAmount: 999 }), eventId: 'e2' },
    { ...b({ subtotalAmount: 3000, bookingFeeAmount: 0 }), eventId: 'e3' },
  ]
  const per: Record<string, { collected: number; dueAtEntry: number; noShow: number }> = {}
  for (const x of all) {
    const cls = classifySale(x)
    if (!cls) continue
    const row = (per[x.eventId] ||= { collected: 0, dueAtEntry: 0, noShow: 0 })
    const amt = saleAmount(x)
    if (cls === 'collected') row.collected += amt
    else if (cls === 'due') row.dueAtEntry += amt
    else row.noShow += amt
  }
  const overall = splitSales(all)
  const sum = (k: 'collected' | 'dueAtEntry' | 'noShow') => Object.values(per).reduce((s, r) => s + r[k], 0)
  assert.equal(sum('collected'), overall.collected)
  assert.equal(sum('dueAtEntry'), overall.dueAtEntry)
  assert.equal(sum('noShow'), overall.noShow)
  assert.equal(overall.collected, 520 + 450 + 3000)
  // each event also matches splitSales on its own bookings
  for (const id of Object.keys(per)) {
    const s = splitSales(all.filter((x) => x.eventId === id))
    assert.deepEqual(per[id], { collected: s.collected, dueAtEntry: s.dueAtEntry, noShow: s.noShow })
  }
})

console.log(`\n${passed} passed`)
