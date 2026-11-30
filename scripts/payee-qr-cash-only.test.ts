// QA walkthrough 30 Nov 2026 (Hitesh) - the direct-payment card said
// "Cash only - no UPI ID on file" and still showed an uploaded QR (with a
// different business name): an organiser could pay the wrong person. The QR
// now shows only alongside a saved UPI ID, and the duplicate "does not
// collect or hold" note is gone. Regression shape: on origin/qa
// payeeQrToShow does not exist and both cards render upiQrUrl on its own,
// so this fails; on the branch it passes.
//
//   npx tsx scripts/payee-qr-cash-only.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { payeeQrToShow } from '../src/lib/venue-direct-pay'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const QR = 'https://example.blob.vercel-storage.com/qr.png'

test('QR shows only with a saved UPI ID', () => {
  assert.equal(payeeQrToShow('owner@upi', QR), QR)
  assert.equal(payeeQrToShow(null, QR), null)
  assert.equal(payeeQrToShow(undefined, QR), null)
  assert.equal(payeeQrToShow('', QR), null)
  assert.equal(payeeQrToShow('   ', QR), null)
  assert.equal(payeeQrToShow('owner@upi', null), null)
  assert.equal(payeeQrToShow('owner@upi', ''), null)
})

for (const [file, obj] of [
  ['src/components/dashboard/DirectPayBookings.tsx', 'b.payee'],
  ['src/components/dashboard/PerformanceDirectPay.tsx', 'p.payeeBlock'],
] as const) {
  test(`${file}: QR gated on the UPI ID; no duplicate payNote line`, () => {
    const src = readFileSync(file, 'utf8')
    assert.ok(src.includes(`payeeQrToShow(${obj}.upiId, ${obj}.upiQrUrl) && (`), 'QR block uses payeeQrToShow')
    assert.ok(!src.includes(`{${obj}.upiQrUrl && (`), 'no bare upiQrUrl check left')
    assert.ok(!/data-afa-payee-note/.test(src), 'duplicate "does not collect or hold" note removed')
    assert.ok(/data-afa-direct-pay-disclosure/.test(src), 'the one disclosure line stays')
  })
}

console.log(`\n${passed} passed`)
