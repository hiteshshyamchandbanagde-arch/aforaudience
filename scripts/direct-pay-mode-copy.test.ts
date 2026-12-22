// BUG-2612-036 - self-tests for src/lib/direct-pay-mode-copy.ts. Run with tsx:
//
//   npx tsx scripts/direct-pay-mode-copy.test.ts
import assert from 'node:assert/strict'
import { payModeCopy } from '../src/lib/direct-pay-mode-copy'
import en from '../src/lib/i18n/dictionaries/en'
import hi from '../src/lib/i18n/dictionaries/hi'
import mr from '../src/lib/i18n/dictionaries/mr'
import bn from '../src/lib/i18n/dictionaries/bn'
import gu from '../src/lib/i18n/dictionaries/gu'
import kn from '../src/lib/i18n/dictionaries/kn'
import ml from '../src/lib/i18n/dictionaries/ml'
import ta from '../src/lib/i18n/dictionaries/ta'
import te from '../src/lib/i18n/dictionaries/te'
import de from '../src/lib/i18n/dictionaries/de'
import es from '../src/lib/i18n/dictionaries/es'
import fr from '../src/lib/i18n/dictionaries/fr'

const DICTIONARIES = { en, hi, mr, bn, gu, kn, ml, ta, te, de, es, fr }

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

test('every dictionary: cash pay line keeps {name} and names AFA; cash confirm keeps {amount} and {name}', () => {
  for (const [id, d] of Object.entries(DICTIONARIES)) {
    const v = d.venueDirectPay
    assert.ok(v.payDirectCashLine.includes('{name}') && v.payDirectCashLine.includes('AFA'), `${id} payDirectCashLine`)
    assert.ok(v.paidCashConfirmBody.includes('{amount}') && v.paidCashConfirmBody.includes('{name}'), `${id} paidCashConfirmBody`)
    assert.ok(!/UPI|UTR/.test(v.payDirectCashLine + v.markedPaidCash + v.iPaidCash), `${id} cash copy has no UPI/UTR wording`)
  }
})

console.log(`\n${passed} passed`)
