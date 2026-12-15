// 30 Nov walkthrough follow-up ("buy-in refunded text") - a cancelled
// direct-pay Buy-in slot (buyInRefundStatus null: nothing was ever paid
// through AFA, nothing refunded) showed "₹300 marked as refunded to the
// artist" on the organiser's event page. Regression shape: on origin/qa
// src/lib/buy-in-refund-line.ts does not exist and the page picks
// d.buyInRefunded for anything not WALLET_CREDITED, so this fails; on the
// branch it passes.
//
//   npx tsx scripts/buy-in-refund-line.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buyInCancelledLineKey } from '../src/lib/buy-in-refund-line'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('null / missing status (direct pay, no refund) -> no line', () => {
  assert.equal(buyInCancelledLineKey(null), null)
  assert.equal(buyInCancelledLineKey(undefined), null)
  assert.equal(buyInCancelledLineKey(''), null)
})

test('REFUNDED -> the refunded line', () => {
  assert.equal(buyInCancelledLineKey('REFUNDED'), 'buyInRefunded')
})

test('WALLET_CREDITED -> the wallet-credit line', () => {
  assert.equal(buyInCancelledLineKey('WALLET_CREDITED'), 'buyInKeptAsCredit')
})

test('an unknown status never claims a refund', () => {
  assert.equal(buyInCancelledLineKey('PENDING'), null)
})

test('organiser event page uses the helper, not "anything but WALLET_CREDITED = refunded"', () => {
  const src = readFileSync('src/app/dashboard/organiser/events/[id]/page.tsx', 'utf8')
  assert.ok(!src.includes("p.buyInRefundStatus === 'WALLET_CREDITED' ? d.buyInKeptAsCredit : d.buyInRefunded"))
  assert.match(src, /buyInCancelledLineKey\(p\.buyInRefundStatus\)/)
})

console.log(`\n${passed} passed`)
