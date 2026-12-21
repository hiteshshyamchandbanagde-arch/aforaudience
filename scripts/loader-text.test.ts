// BUG-2612-039 - self-tests for src/lib/loader-text.ts. Run with tsx:
//
//   npx tsx scripts/loader-text.test.ts
import assert from 'node:assert/strict'
import { HOME_LOADER_TEXT, v2LoaderText } from '../src/lib/loader-text'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('no label = the home line', () => {
  assert.equal(v2LoaderText(), HOME_LOADER_TEXT)
  assert.equal(v2LoaderText(''), HOME_LOADER_TEXT)
  assert.equal(v2LoaderText('  '), HOME_LOADER_TEXT)
  assert.equal(v2LoaderText(null), HOME_LOADER_TEXT)
})

test('an explicit "Loading..." stays "Loading..." (the event page after save)', () => {
  assert.equal(v2LoaderText('Loading...'), 'Loading...')
})

test('any other label is kept', () => {
  assert.equal(v2LoaderText('Loading organisers...'), 'Loading organisers...')
})

console.log(`\n${passed} passed`)
