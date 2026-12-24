// Nightly fix 24 Dec 2026 (run 51484292434) - the R4 / GEN-2612-025 "flag
// OFF" contract for artist Pay online, kept where it always runs. QA now has
// FLAG_RAZORPAY_CONNECT ON, so e2e/artist-online-pay.spec.ts asserts the ON
// contract there and the OFF contract only on previews; this self-test pins
// the OFF rules on every push:
//   - isFlagOn('RAZORPAY_CONNECT') is ON only for exactly '1';
//   - artistPayOnlineDecision refuses with 'flag_off' before anything else;
//   - /api/razorpay/oauth/status answers { enabled: false } first thing;
//   - start / disconnect / pay-online / pay-online confirm are 404 first thing;
//   - /api/performances/direct-pay gives payOnline null on every item.
// The routes import prisma / next-auth, so their gates are checked from the
// source (same style as scripts/artist-payment-mode.test.ts).
//
//   npx tsx scripts/artist-online-pay-flag-off.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isFlagOn } from '../src/lib/feature-flags'
import { artistPayOnlineDecision } from '../src/lib/artist-online-pay'

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (e) {
    failed++
    console.error(`FAIL - ${name}\n${(e as Error).message}`)
  }
}

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const GATE_404 = "if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ error: 'Not found' }, { status: 404 })"

test('RAZORPAY_CONNECT is ON only for exactly "1"', () => {
  for (const v of [undefined, '', '0', 'true', 'on', ' 1']) {
    assert.equal(isFlagOn('RAZORPAY_CONNECT', { FLAG_RAZORPAY_CONNECT: v }), false, String(v))
  }
  assert.equal(isFlagOn('RAZORPAY_CONNECT', { FLAG_RAZORPAY_CONNECT: '1' }), true)
})

test('flag OFF: no Pay online for any row, even a connected payee and a payable row', () => {
  const row = {
    compensationType: 'BUY_IN',
    buyInAmount: 500,
    feeAmount: null,
    directPayStatus: 'AWAITING_PAYMENT',
    cancelledAt: null,
    eventStatus: 'APPROVED',
    onlinePaidAt: null,
    expiresAt: null,
  }
  const conn = { status: 'CONNECTED', publicToken: 'pk', razorpayAccountId: 'acc_x' }
  for (const actor of [undefined, 'ARTIST', 'ORGANISER'] as const) {
    assert.deepEqual(
      artistPayOnlineDecision({ flagOn: false, row: row as never, payeeConnection: conn as never, actor }),
      { ok: false, reason: 'flag_off' }
    )
  }
})

test('flag OFF: oauth status answers { enabled: false } before session or role', () => {
  const route = src('src/app/api/razorpay/oauth/status/route.ts')
  const gate = "if (!isFlagOn('RAZORPAY_CONNECT')) return NextResponse.json({ enabled: false })"
  assert.ok(route.includes(gate), 'status gate')
  assert.ok(route.indexOf(gate) < route.indexOf('getServerSession('), 'gate before the session read')
  assert.ok(route.indexOf(gate) < route.indexOf("role === 'artist'"), 'gate before ?as=artist')
})

test('flag OFF: start, disconnect, pay-online and its confirm are 404 first thing', () => {
  for (const f of [
    'src/app/api/razorpay/oauth/start/route.ts',
    'src/app/api/razorpay/oauth/disconnect/route.ts',
    'src/app/api/performances/[id]/pay-online/route.ts',
    'src/app/api/performances/[id]/pay-online/confirm/route.ts',
  ]) {
    const route = src(f)
    assert.ok(route.includes(GATE_404), `${f}: 404 gate`)
    const i = route.indexOf(GATE_404)
    for (const later of ['getServerSession(', 'prisma.']) {
      const j = route.indexOf(later)
      if (j !== -1) assert.ok(i < j, `${f}: gate before ${later}`)
    }
  }
})

test('flag OFF: the direct-pay list gives payOnline null on every item', () => {
  const route = src('src/app/api/performances/direct-pay/route.ts')
  assert.match(route, /const flagOn = isFlagOn\('RAZORPAY_CONNECT'\)/)
  assert.match(route, /const payOnlineFor = .*=> \{\n\s*if \(!flagOn\) return null\n/)
  assert.match(route, /payOnline: payOnlineFor\(p, viewer\)/)
})

if (failed) {
  console.error(`${failed} failed`)
  process.exit(1)
}
console.log('all passed')
