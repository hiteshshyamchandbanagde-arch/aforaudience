// S1 (22 Dec 2026) item 3 - "Venue request accepted - pay the owner" push to
// the organiser says "Pay ₹X online or directly by <deadline>" (online first)
// when the owner's Razorpay is CONNECTED and flag RAZORPAY_CONNECT is ON;
// unchanged (direct only) otherwise.
// Regression shape: on origin/qa venueDirectAcceptPush has no payOnline
// argument and the route never asks, so the "online" assertions fail.
//
//   npx tsx scripts/venue-accept-push-online.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { venueDirectAcceptPush } from '../src/lib/direct-pay-honesty'
import { payOnlineDecision } from '../src/lib/venue-online-pay'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const deadline = new Date('2027-01-05T14:00:00Z') // 5 Jan, 7:30 pm IST

test('connected owner: online first, then directly, with the deadline', () => {
  const p = venueDirectAcceptPush('Blue Room', 7500, deadline, true)
  assert.equal(p.title, 'Venue request accepted - pay the owner')
  assert.match(p.body, /Pay ₹7,500 online or directly by 5 Jan/)
  assert.ok(p.body.indexOf('online') < p.body.indexOf('directly'), p.body)
  assert.match(p.body, /If you pay directly, tap "I've paid"/)
})

test('not connected: unchanged direct-only line', () => {
  for (const p of [venueDirectAcceptPush('Blue Room', 7500, deadline, false), venueDirectAcceptPush('Blue Room', 7500, deadline)]) {
    assert.equal(p.body, `Blue Room accepted. Pay ₹7,500 directly by 5 Jan, 7:30 pm, then tap "I've paid".`)
    assert.doesNotMatch(p.body, /online/)
  }
})

test('no deadline: 48 h wording in both variants', () => {
  assert.match(venueDirectAcceptPush('Blue Room', 7500, null, true).body, /online or directly within 48 hours/)
  assert.match(venueDirectAcceptPush('Blue Room', 7500, null, false).body, /directly within 48 hours/)
})

test('the choice is flag × connection (payOnlineDecision)', () => {
  const booking = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', expiresAt: null, amount: 7500 }
  const conn = { status: 'CONNECTED', razorpayAccountId: 'acc_1', publicToken: 'pt' }
  assert.equal(payOnlineDecision({ flagOn: true, connection: conn, booking }).ok, true)
  assert.equal(payOnlineDecision({ flagOn: false, connection: conn, booking }).ok, false)
  assert.equal(payOnlineDecision({ flagOn: true, connection: null, booking }).ok, false)
  assert.equal(payOnlineDecision({ flagOn: true, connection: { ...conn, status: 'DISCONNECTED' }, booking }).ok, false)
})

test('accept route passes the payOnline decision into the push', () => {
  const src = readFileSync('src/app/api/venue-bookings/[id]/route.ts', 'utf8')
  assert.match(src, /payOnlineFor\(/)
  assert.match(src, /venueDirectAcceptPush\([^)]*canPayOnline\)/)
  assert.match(src, /\.catch\(\(\) => false\)/)
})

console.log(`\n${passed} passed`)
