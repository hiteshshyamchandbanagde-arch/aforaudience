// QA walkthrough 30 Nov 2026 (Hitesh) - a ₹0 venue deal confirms on accept.
// Before: accepting ₹0 asked the owner for a UPI ID (or "cash only"), then
// sat at "Accepted - awaiting payment" with a 48h expiry until the organiser
// marked ₹0 as paid and the owner confirmed receipt. Regression shape: on
// origin/qa hasAmountToPay does not exist and neither accept route guards
// the direct-pay path on the amount, so this fails; on the branch it passes.
//
//   npx tsx scripts/venue-zero-amount-accept.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hasAmountToPay } from '../src/lib/venue-direct-pay'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('hasAmountToPay: only an amount above 0 needs paying', () => {
  for (const v of [1, 500, '2500', 0.5]) assert.equal(hasAmountToPay(v), true, String(v))
  for (const v of [0, '0', -5, null, undefined, '', 'abc', NaN]) assert.equal(hasAmountToPay(v), false, String(v))
})

test('negotiated (Flexible) accept: direct-pay path only when there is an amount to pay', () => {
  const src = readFileSync('src/app/api/venue-booking-requests/[id]/route.ts', 'utf8')
  assert.match(src, /const toPay = hasAmountToPay\(lastOffer\.amount\)/)
  assert.match(src, /const direct = toPay && shouldUseDirectPay\(/)
  // A ₹0 deal goes down the CONFIRMED path with no platform fee.
  assert.match(src, /platformFeeAmount: toPay \? \(platformSettings\?\.flatVenueBookingFee \?\? 199\) : 0/)
  // The UPI-required refusal is only reachable on the direct path.
  assert.match(src, /if \(direct && callerSide === 'VENUE_OWNER' && !request\.venue\.owner\.upiId/)
})

test('fixed-rate accept: direct-pay path only when the booking has an amount to pay', () => {
  const src = readFileSync('src/app/api/venue-bookings/[id]/route.ts', 'utf8')
  const directDecl = src.slice(src.indexOf('const direct ='), src.indexOf('if (direct && !booking.venue.owner.upiId'))
  assert.match(directDecl, /hasAmountToPay\(booking\.amount\)/)
})

console.log(`\n${passed} passed`)
