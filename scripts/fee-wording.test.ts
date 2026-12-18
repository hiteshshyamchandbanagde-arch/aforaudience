// GEN-2609-009 - booking-fee wording. Run with tsx:
//
//   npx tsx scripts/fee-wording.test.ts
//
// The bug: the booking fee was described as "Supports the artist
// ecosystem", which reads as if the money goes to artists. It is the
// platform's fee (docs/design.md §4.5: artists pay 0% commission), so the
// seats-page hint, the checkout hint and the confirmation email now say
// so plainly. Every locale keeps the brand "AforAudience" and "0%" in both
// hints ("0 %" allowed for de/fr/es typography), which is what this checks (no translation of the old line can
// pass it).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = path.join(__dirname, '..')
const LOCALES = ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'gu', 'bn', 'de', 'fr', 'es']

async function main() {
  for (const id of LOCALES) {
    const dict = (await import(`../src/lib/i18n/dictionaries/${id}`)).default
    await test(`${id}: seats-page fee hint names the platform, not the artists`, () => {
      const hint: string = dict.eventDetailPage.bookingFeeHint
      assert.ok(hint.includes('AforAudience'), `${id} bookingFeeHint: ${hint}`)
      assert.ok(/0\s?%/.test(hint), `${id} bookingFeeHint: ${hint}`)
      assert.ok(!/ecosystem/i.test(hint), `${id} bookingFeeHint: ${hint}`)
    })
    await test(`${id}: checkout fee hint names the platform, not the artists`, () => {
      const hint: string = dict.checkoutPage.bookingFeeHintCheckout
      assert.ok(hint.includes('AforAudience'), `${id} bookingFeeHintCheckout: ${hint}`)
      assert.ok(/0\s?%/.test(hint), `${id} bookingFeeHintCheckout: ${hint}`)
      assert.ok(!/ecosystem/i.test(hint), `${id} bookingFeeHintCheckout: ${hint}`)
    })
  }

  await test('confirmation email fee line names the platform fee', () => {
    const src = readFileSync(path.join(ROOT, 'src/lib/email.ts'), 'utf8')
    assert.ok(!src.includes('Supports the artist ecosystem'))
    assert.ok(src.includes('AforAudience platform fee'))
  })

  console.log(`\n${passed} passed`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
