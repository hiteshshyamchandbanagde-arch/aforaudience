// BUG-2612-036 - self-tests for src/lib/direct-pay-mode-copy.ts. Run with tsx:
//
//   npx tsx scripts/direct-pay-mode-copy.test.ts
import assert from 'node:assert/strict'
import { payModeCopy } from '../src/lib/direct-pay-mode-copy'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('no UPI ID: cash-only, no UTR field, cash pay line, "I\'ve paid in cash"', () => {
  const c = payModeCopy({ upiId: null, directPayStatus: 'AWAITING_PAYMENT' })
  assert.equal(c.cash, true)
  assert.equal(c.showUtrField, false)
  assert.equal(c.payLine, 'payDirectCashLine')
  assert.equal(c.markPaidLabel, 'iPaidCash')
  assert.equal(c.showExpires, true)
})

test('blank UPI ID counts as cash-only', () => {
  assert.equal(payModeCopy({ upiId: '  ', directPayStatus: 'AWAITING_PAYMENT' }).cash, true)
})

test('cash booking marked paid: owner sees the cash line, no Expires', () => {
  const c = payModeCopy({ upiId: undefined, directPayStatus: 'PAID_MARKED' })
  assert.equal(c.ownerProof, 'cash')
  assert.equal(c.showExpires, false)
})

test('venue WITH UPI: unchanged (UTR field, UPI-or-cash line, "I\'ve paid", UTR proof)', () => {
  const c = payModeCopy({ upiId: 'venue@upi', directPayStatus: 'AWAITING_PAYMENT' })
  assert.deepEqual(c, { cash: false, showUtrField: true, payLine: 'payDirectLine', markPaidLabel: 'iPaid', ownerProof: 'utr', showExpires: true })
})

test('UPI booking marked paid: no Expires either', () => {
  assert.equal(payModeCopy({ upiId: 'venue@upi', directPayStatus: 'PAID_MARKED' }).showExpires, false)
})

console.log(`\n${passed} passed`)
