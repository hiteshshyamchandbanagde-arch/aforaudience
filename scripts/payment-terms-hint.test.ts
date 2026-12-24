// Batch 1 item 4 (24 Dec 2026) - paymentTermsHint on Edit and Create Event
// promised the organiser "can still negotiate a different amount" when
// approving an application. Approve has no amount step, so the promise is
// gone in all 12 dictionaries. Regression shape: on origin/qa every
// dictionary's Edit Event hint carries the second clause, so this fails.
//   npx tsx scripts/payment-terms-hint.test.ts
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const LOCALES = ['bn', 'de', 'en', 'es', 'fr', 'gu', 'hi', 'kn', 'ml', 'mr', 'ta', 'te']

// Every string under a key named paymentTermsHint, wherever it sits.
function hints(obj: unknown, out: string[] = []): string[] {
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (k === 'paymentTermsHint' && typeof v === 'string') out.push(v)
      else hints(v, out)
    }
  }
  return out
}

async function main() {
  await test('all 12 dictionaries are checked', () => {
    const files = readdirSync('src/lib/i18n/dictionaries').filter((f) => /^[a-z]{2}\.ts$/.test(f)).map((f) => f.slice(0, 2)).sort()
    assert.deepEqual(files, LOCALES)
  })
  for (const l of LOCALES) {
    await test(`${l}: no paymentTermsHint promises a different amount at approval`, async () => {
      const dict = (await import(`../src/lib/i18n/dictionaries/${l}`)).default
      const list = hints(dict)
      assert.equal(list.length, 2, `${l}: expected the Create and Edit Event hints`)
      for (const h of list) {
        // the promise was always a second clause after " - "
        assert.ok(!h.includes(' - '), `${l}: "${h}"`)
        assert.ok(h.length > 0)
      }
    })
  }
  await test('en: the hint says only what is true', async () => {
    const list = hints((await import('../src/lib/i18n/dictionaries/en')).default)
    for (const h of list) {
      assert.ok(!/negotiat|different amount|when approving/i.test(h), h)
      assert.match(h, /^Shown to Artists before they apply/)
    }
  })
  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
