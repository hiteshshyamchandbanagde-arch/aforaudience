// B7 items 1+2 (23 Dec evening phone test) - the door scan banner: white
// text on green and red (WCAG AA on the real token values), "Admit N" as
// the largest line, a real Check in button for a listed guest, and the
// pay-at-entry collect line.
//
//   npx tsx scripts/door-banner.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { contrastRatio } from '../src/lib/design-tokens'
import { DOOR_BANNER_COLORS, admitLine, collectForAllLine, doorBannerStyle, doorPayment, doorPaymentLine } from '../src/lib/door-banner'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const css = read('src/app/globals.css')
function tokenValue(name: string): string {
  const m = css.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([^;]+);`))
  assert.ok(m, `token ${name} in globals.css`)
  return m![1].trim()
}

const copy = { alreadyPaidAt: 'Already paid {amount} at {time}', collectForAll: 'Collect {amount} for all {n} seats', admitN: 'Admit {n}' }
const page = read('src/app/dashboard/organiser/events/[id]/checkin/page.tsx')
const route = read('src/app/api/events/[id]/checkin/route.ts')

test('green and red banners use white text at WCAG AA (4.5:1) on the token values', () => {
  for (const pair of [DOOR_BANNER_COLORS.ok, DOOR_BANNER_COLORS.fail]) {
    assert.equal(pair.fg, '--afa-white')
    const r = contrastRatio(tokenValue(pair.fg), tokenValue(pair.bg))
    assert.ok(r !== null && r >= 4.5, `${pair.fg} on ${pair.bg} = ${r}`)
  }
  assert.deepEqual(doorBannerStyle(true), { background: 'var(--afa-forest)', color: 'var(--afa-white)' })
  assert.deepEqual(doorBannerStyle(false), { background: 'var(--afa-error)', color: 'var(--afa-white)' })
})

test('the check-in page banner takes its colours from doorBannerStyle, no near-black text', () => {
  assert.match(page, /\.\.\.doorBannerStyle\(lastResult\.ok\)/)
  assert.doesNotMatch(page, /color: lastResult\.reason === 'CANCELLED' \? 'var\(--afa-white\)' : 'var\(--afa-on-fill-solid\)'/)
})

test('"Admit N" is the largest line, then the name', () => {
  assert.equal(admitLine(2, copy), 'Admit 2')
  assert.equal(admitLine(0, copy), null)
  assert.equal(admitLine(undefined, copy), null)
  const admitAt = page.indexOf('data-afa-checkin-admit')
  const nameAt = page.indexOf('data-afa-checkin-name')
  assert.ok(admitAt > 0 && nameAt > admitAt, 'admit line renders before the name')
  assert.match(page.slice(admitAt, admitAt + 300), /--afa-text-page-title-lg/)
})

test('the listed guest Check in button is a filled button on the banner', () => {
  const at = page.indexOf('data-afa-checkin-guest-button')
  assert.ok(at > 0)
  const block = page.slice(at - 200, at + 500)
  assert.match(block, /variant="solid"/)
  assert.match(block, /background: 'var\(--afa-white\)'/)
})

// B7 FIX-1 (Hitesh, 23 Dec) replaced item 2's default ("buyer pays, a guest
// scan names the host"): the first person in pays for all seats, so these
// cases now check the PAYMENT_DUE prompt and the "Already paid" line.
test('pay at entry: collect for all seats, then "Already paid ₹1,000 at 20:49"', () => {
  assert.equal(collectForAllLine(1000, 2, copy), 'Collect ₹1,000 for all 2 seats')
  const at = '2026-12-23T15:19:00.000Z'
  assert.deepEqual(doorPayment({ kind: 'alreadyPaid', amount: 1000, at }), { kind: 'alreadyPaid', amount: 1000, at })
  assert.equal(doorPaymentLine(doorPayment({ kind: 'alreadyPaid', amount: 1000, at }), copy), 'Already paid ₹1,000 at 8:49 pm') // batch 4 D item 3: was 20:49 (one clock style)
  assert.equal(doorPaymentLine(doorPayment({ kind: 'record', amount: 123456 }, new Date(at)), copy), 'Already paid ₹1,23,456 at 8:49 pm')
})

test('paid online or free, or still due: no paid line on the banner', () => {
  assert.equal(doorPayment({ kind: 'none' }), null)
  assert.equal(doorPayment({ kind: 'due', amount: 1000 }), null)
  assert.equal(doorPaymentLine(null, copy), null)
})

test('the check-in API sends the payment for buyer and guest scans', () => {
  assert.match(route, /payment: doorPayment\(door\.step \?\? \{ kind: 'none' \}, now\)/)
  assert.match(route, /payment: doorPayment\(result\.step \?\? \{ kind: 'none' \}, now\)/)
})

test('the door page shows Collect for all seats with Paid, let in / Not paid', () => {
  assert.match(page, /data-afa-door-payment-due/)
  assert.match(page, /collectForAllLine\(paymentDue\.amount, paymentDue\.seats, c\)/)
  assert.match(page, /data-afa-door-paid[\s\S]{0,400}submitCode\(t\.code, true\)/)
  assert.match(page, /data-afa-door-not-paid onClick=\{\(\) => setPaymentDue\(null\)\}/)
  // no camera re-scan behind the open prompt
  assert.match(page, /!entryPaid && \(scanningRef\.current \|\| paymentDueRef\.current\)/)
})

console.log(`\n${passed} passed`)
