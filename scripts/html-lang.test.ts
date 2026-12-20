// BUG-2612-027 - self-tests for src/lib/i18n/html-lang.ts (the pre-paint
// <html lang> script) and the LocaleProvider wiring. Run with tsx:
//
//   npx tsx scripts/html-lang.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { htmlLangFor, htmlLangInlineScript, LOCALE_STORAGE_KEY } from '../src/lib/i18n/html-lang'
import { VALID_LOCALE_IDS } from '../src/lib/i18n/locales'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

// Runs the inline script against a fake document/localStorage.
function runScript(stored: string | null, throws = false): string {
  const doc = { documentElement: { lang: 'en' } }
  const ls = {
    getItem: (k: string) => {
      if (throws) throw new Error('blocked')
      return k === LOCALE_STORAGE_KEY ? stored : null
    },
  }
  new Function('document', 'localStorage', htmlLangInlineScript())(doc, ls)
  return doc.documentElement.lang
}

test('stored locale wins, unknown/empty falls back to en', () => {
  assert.equal(htmlLangFor('hi'), 'hi')
  assert.equal(htmlLangFor('mr'), 'mr')
  assert.equal(htmlLangFor(null), 'en')
  assert.equal(htmlLangFor(''), 'en')
  assert.equal(htmlLangFor('xx'), 'en')
})

test('inline script sets html lang for every supported locale', () => {
  for (const id of VALID_LOCALE_IDS) assert.equal(runScript(id), id)
})

test('inline script keeps en when nothing/garbage is stored or storage throws', () => {
  assert.equal(runScript(null), 'en')
  assert.equal(runScript('<script>'), 'en')
  assert.equal(runScript('hi', true), 'en')
})

test('storage key matches the one LocaleProvider writes', () => {
  const src = readFileSync('src/lib/i18n/translate.tsx', 'utf8')
  assert.match(src, /LOCALE_STORAGE_KEY/)
  assert.doesNotMatch(src, /const STORAGE_KEY = "afa-locale"/)
})

test('root layout runs the pre-paint lang script in <head>', () => {
  const src = readFileSync('src/app/layout.tsx', 'utf8')
  const head = src.slice(src.indexOf('<head>'), src.indexOf('</head>'))
  assert.match(head, /htmlLangInlineScript\(\)/)
})

test('LocaleProvider does not write the default lang before the saved locale is read', () => {
  const src = readFileSync('src/lib/i18n/translate.tsx', 'utf8')
  assert.match(src, /localeRead/)
})

console.log(`\n${passed} passed`)
