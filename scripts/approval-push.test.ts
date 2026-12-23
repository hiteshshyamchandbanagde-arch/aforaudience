// 23 Dec B2-C1 - self-tests for src/lib/approval-push.ts. Regression shape:
// on origin/qa the module does not exist (every approval said "You're in the
// lineup!" and opened Find gigs even with a buy-in due), so this fails.
//   npx tsx scripts/approval-push.test.ts
import assert from 'node:assert/strict'
import { ARTIST_PAYMENTS_URL, buyInDue, lineupPush } from '../src/lib/approval-push'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const due = new Date('2026-12-25T14:30:00Z') // 25 Dec, 8:00 pm IST
const buyIn = { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'AWAITING_PAYMENT', expiresAt: due }

test('buy-in due: approved + pay by <date, time>, opens the payment card', () => {
  const p = lineupPush('Open Mic', buyIn, 'x')
  assert.equal(p.title, "You're approved for Open Mic")
  assert.match(p.body, /^You're approved for "Open Mic"\. Pay ₹500 by 25 Dec 2026, 8:00\s?pm to confirm your spot\.$/i)
  assert.equal(p.url, ARTIST_PAYMENTS_URL)
  assert.equal(ARTIST_PAYMENTS_URL, '/dashboard/artist#artist-payments')
})
test('nothing due: "You\'re in the lineup!" to Find gigs, as before', () => {
  for (const slot of [null, { compensationType: 'FREE' }, { compensationType: 'PAID', directPayStatus: 'AWAITING_PAYMENT' }, { ...buyIn, directPayStatus: 'CONFIRMED' }, { ...buyIn, directPayStatus: null }]) {
    const p = lineupPush('Open Mic', slot, 'You were approved.')
    assert.equal(p.title, "You're in the lineup!")
    assert.equal(p.body, 'You were approved.')
    assert.equal(p.url, '/dashboard/artist/events')
  }
})
test('buyInDue needs a positive amount', () => {
  assert.equal(buyInDue({ ...buyIn, buyInAmount: 0 }), null)
  assert.deepEqual(buyInDue(buyIn), { amount: 500, dueBy: due })
})

console.log(`\n${passed} passed`)
