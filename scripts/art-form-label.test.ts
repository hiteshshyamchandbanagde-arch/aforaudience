// B5 FIX-2 - self-test for src/lib/art-form-label.ts and its wiring into the
// organiser's application card. Regression: on origin/qa the card printed
// the stored art form ("Poetry") in English in hi/mr/de
// (e2e/dashboard-i18n-organiser.spec.ts:225). On origin/qa the module does
// not exist and the card joins app.artist.genre raw, so this fails there.
//
//   npx tsx scripts/art-form-label.test.ts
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

const ROOT = join(__dirname, '..')
const LIB = join(ROOT, 'src/lib/art-form-label.ts')
const PAGE = join(ROOT, 'src/app/dashboard/organiser/events/[id]/page.tsx')

async function main() {
  await test('src/lib/art-form-label.ts exists', () => {
    assert.ok(existsSync(LIB), 'src/lib/art-form-label.ts missing')
  })
  await test('the application card renders the art form through artFormLine', () => {
    const src = readFileSync(PAGE, 'utf8')
    const line = src.split('\n').find((l) => l.includes('data-afa-application-art-form'))
    assert.ok(line, 'no data-afa-application-art-form element on the card')
    assert.match(line!, /artFormLine\(app\.artist\.genre, locale, tr\.eventTypes\)/)
    assert.doesNotMatch(line!, /genre\.slice\(0, 2\)\.join/, 'card still joins the stored art forms raw')
  })
  if (!existsSync(LIB)) return finish()

  const { artFormLabel, artFormLine } = await import('../src/lib/art-form-label')
  const hi = (await import('../src/lib/i18n/dictionaries/hi')).default
  const de = (await import('../src/lib/i18n/dictionaries/de')).default
  const en = (await import('../src/lib/i18n/dictionaries/en')).default

  await test('hi: Poetry reads as the Hindi event-type label', () => {
    assert.equal(artFormLabel('Poetry', 'hi', hi.eventTypes), hi.eventTypes.POETRY)
    assert.notEqual(hi.eventTypes.POETRY, 'Poetry')
  })
  await test('de: Stand-up Comedy and Theatre / Drama translate', () => {
    assert.equal(artFormLabel('Stand-up Comedy', 'de', de.eventTypes), de.eventTypes.STAND_UP)
    assert.equal(artFormLabel('Theatre / Drama', 'de', de.eventTypes), de.eventTypes.THEATER)
  })
  await test('en keeps the artist preset wording', () => {
    assert.equal(artFormLabel('Stand-up Comedy', 'en', en.eventTypes), 'Stand-up Comedy')
    assert.equal(artFormLabel('Poetry', 'en', en.eventTypes), 'Poetry')
  })
  await test('a free-typed art form keeps the stored text', () => {
    assert.equal(artFormLabel('Beatbox Fusion', 'hi', hi.eventTypes), 'Beatbox Fusion')
  })
  await test('line: first two, blanks dropped, joined with a middle dot', () => {
    assert.equal(artFormLine(['Poetry', ' ', 'Beatbox Fusion', 'Magic'], 'hi', hi.eventTypes), `${hi.eventTypes.POETRY} · Beatbox Fusion`)
    assert.equal(artFormLine(undefined, 'hi', hi.eventTypes), '')
    assert.equal(artFormLine([], 'de', de.eventTypes), '')
  })
  finish()
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}

main()
