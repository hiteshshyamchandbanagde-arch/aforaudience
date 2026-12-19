// BUG-2609-076 part 2 - /register's "Try more" username suggestion link
// drew the 🔀 emoji. It now draws the app's line icon (Icon "sparkle",
// currentColor = the link's theme colour) and every locale's label is
// text only. Run with tsx:
//
//   npx tsx scripts/register-try-more.test.ts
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
const EMOJI = /\p{Extended_Pictographic}/u

async function main() {
  for (const id of LOCALES) {
    const dict = (await import(`../src/lib/i18n/dictionaries/${id}`)).default
    await test(`${id}: tryMoreButton has no emoji`, () => {
      const label: string = dict.registerPage.tryMoreButton
      assert.ok(!EMOJI.test(label), `${id}: ${label}`)
      assert.equal(label, label.trim())
    })
  }
  await test('RegisterForm draws the line icon beside the label', () => {
    const src = readFileSync(path.join(ROOT, 'src/app/(auth)/register/RegisterForm.tsx'), 'utf8')
    assert.ok(/<Icon name="sparkle"[^>]*\/>\s*\{tr\.registerPage\.tryMoreButton\}/.test(src))
  })
  console.log(`\n${passed} passed`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
