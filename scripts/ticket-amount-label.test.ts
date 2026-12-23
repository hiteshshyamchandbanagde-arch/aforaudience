// BUG-2612-008 - self-tests for src/lib/ticket-amount-label.ts (the amount
// B6 items 7 + 11 (23 Dec): values now read ₹ (was "INR ") and the fee row is AFORAUDIENCE FEE (was BOOKING FEE).
// rows printed on the ticket PDF and in the ticket email).
//
//   npx tsx scripts/ticket-amount-label.test.ts
import assert from 'node:assert/strict'
import { ticketAmountLabel, ticketAmountRows } from '../src/lib/ticket-amount-label'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('pay at entry 800 → DUE AT ENTRY, never AMOUNT PAID', () => {
  const rows = ticketAmountRows({ totalAmount: 800, subtotalAmount: 800, bookingFeeAmount: 0, payAtEntry: true })
  assert.deepEqual(rows, [{ label: 'DUE AT ENTRY', value: '₹800 · pay the organiser (cash/UPI)' }])
  assert.ok(!rows.some((r) => /PAID/.test(r.label)))
})

test('pay at entry with a fee still says DUE AT ENTRY', () => {
  const r = ticketAmountLabel({ totalAmount: 1050, subtotalAmount: 1000, bookingFeeAmount: 50, payAtEntry: true })
  assert.equal(r.label, 'DUE AT ENTRY')
  assert.equal(r.value, '₹1,050 · pay the organiser (cash/UPI)')
})

test('paid online 800 → AMOUNT PAID', () => {
  assert.deepEqual(ticketAmountLabel({ totalAmount: 800, subtotalAmount: 800, bookingFeeAmount: 0 }), { label: 'AMOUNT PAID', value: '₹800' })
  assert.deepEqual(ticketAmountLabel({ totalAmount: 800, subtotalAmount: 800, bookingFeeAmount: 0, payAtEntry: false }), { label: 'AMOUNT PAID', value: '₹800' })
})

test('free (0) → Free entry, also when marked pay at entry', () => {
  assert.deepEqual(ticketAmountLabel({ totalAmount: 0, subtotalAmount: 0, bookingFeeAmount: 0 }), { label: 'AMOUNT PAID', value: 'Free entry' })
  assert.deepEqual(ticketAmountLabel({ totalAmount: 0, subtotalAmount: 0, bookingFeeAmount: 0, payAtEntry: true }), { label: 'AMOUNT PAID', value: 'Free entry' })
})

test('fee > 0 paid online keeps the TICKET / AFORAUDIENCE FEE / TOTAL PAID split', () => {
  assert.deepEqual(ticketAmountRows({ totalAmount: 1050, subtotalAmount: 1000, bookingFeeAmount: 50 }), [
    { label: 'TICKET', value: '₹1,000' },
    { label: 'AFORAUDIENCE FEE', value: '₹50' },
    { label: 'TOTAL PAID', value: '₹1,050' },
  ])
})

console.log(`\n${passed} passed`)
