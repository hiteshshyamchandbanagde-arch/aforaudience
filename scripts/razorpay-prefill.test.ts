// S2 (22 Dec) - self-test for src/lib/razorpay-prefill.ts and its two callers
// (ticket checkout + venue Pay online). Regression shape: on origin/qa the
// module does not exist and the venue Pay online call passes no prefill, so
// this fails; passes on the branch.
//
//   npx tsx scripts/razorpay-prefill.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
let failed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failed++
    console.log(`not ok - ${name}\n${(e as Error).message}`)
  }
}
function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}

const ROOT = join(__dirname, '..')
const MOD = join(ROOT, 'src/lib/razorpay-prefill.ts')

async function main() {
  await test('src/lib/razorpay-prefill.ts exists', () => {
    assert.ok(existsSync(MOD), 'src/lib/razorpay-prefill.ts missing')
  })
  if (!existsSync(MOD)) return finish()
  const { buildRazorpayPrefill, razorpayContact } = await import('../src/lib/razorpay-prefill')

  await test('verified phone -> contact as E.164 digits without +', () => {
    const p = buildRazorpayPrefill({ name: 'Asha', email: 'a@x.in', phone: '+919876543210', isVerified: true })
    assert.deepEqual(p, { name: 'Asha', email: 'a@x.in', contact: '919876543210' })
  })
  await test('unverified phone -> contact omitted, email kept', () => {
    const p = buildRazorpayPrefill({ email: 'a@x.in', phone: '+919876543210', isVerified: false })
    assert.deepEqual(p, { email: 'a@x.in' })
    assert.ok(!('contact' in p))
  })
  await test('verified flag missing -> treated as unverified', () => {
    const p = buildRazorpayPrefill({ email: 'a@x.in', phone: '+919876543210' })
    assert.equal(p.contact, undefined)
  })
  await test('no phone -> contact omitted, email always', () => {
    assert.deepEqual(buildRazorpayPrefill({ email: 'a@x.in', phone: null, isVerified: true }), { email: 'a@x.in' })
  })
  await test('empty/null user -> empty prefill', () => {
    assert.deepEqual(buildRazorpayPrefill(null), {})
    assert.deepEqual(buildRazorpayPrefill({ name: '  ', email: '' }), {})
  })
  await test('contact normalisation', () => {
    assert.equal(razorpayContact('+91 98765-43210'), '919876543210')
    assert.equal(razorpayContact('9876543210'), '919876543210')
    assert.equal(razorpayContact('09876543210'), '919876543210')
    assert.equal(razorpayContact('+14155550123'), '14155550123')
    assert.equal(razorpayContact('123'), undefined)
    assert.equal(razorpayContact(''), undefined)
  })

  await test('session user mapping: displayName over login name, isVerified strict', async () => {
    const { prefillUserFromSession } = await import('../src/lib/razorpay-prefill')
    assert.deepEqual(prefillUserFromSession({ name: 'asha_k', displayName: 'Asha K', email: 'a@x.in', phone: '+919876543210', isVerified: true }),
      { name: 'Asha K', email: 'a@x.in', phone: '+919876543210', isVerified: true })
    assert.equal(prefillUserFromSession({ phone: '+919876543210', isVerified: 'yes' })?.isVerified, false)
    assert.equal(prefillUserFromSession(undefined), null)
  })
  await test('ticket checkout uses the builder (no raw session phone)', () => {
    const src = readFileSync(join(ROOT, 'src/app/checkout/[bookingId]/page.tsx'), 'utf8')
    assert.match(src, /buildRazorpayPrefill\(/)
    assert.doesNotMatch(src, /contact:\s*\(session\?\.user as any\)\?\.phone/)
  })
  await test('venue Pay online passes a prefill from the builder', () => {
    const src = readFileSync(join(ROOT, 'src/components/dashboard/DirectPayBookings.tsx'), 'utf8')
    const call = src.slice(src.indexOf('openRazorpayCheckout({'), src.indexOf('openRazorpayCheckout({') + 600)
    assert.match(call, /prefill:\s*buildRazorpayPrefill\(/)
  })
  finish()
}
main()
