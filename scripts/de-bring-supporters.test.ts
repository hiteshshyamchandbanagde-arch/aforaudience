// German bringSupporters line (Browse Events, +1 requirement). The e2e
// English checker (e2e/dashboard-i18n-artist.spec.ts:197, Browse Events in
// de) read "Bring {n} Unterstützer mit, ..." as English because it starts
// with "Bring". Regression shape: fails on origin/qa, passes on the fix.
//
//   npx tsx scripts/de-bring-supporters.test.ts
import assert from 'node:assert/strict'
import de from '../src/lib/i18n/dictionaries/de'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const value = (de as unknown as { artistDashboard: { bringSupporters: string } }).artistDashboard.bringSupporters

test('de bringSupporters is a string', () => {
  assert.equal(typeof value, 'string')
})

test('de bringSupporters does not start with the English word "Bring"', () => {
  assert.doesNotMatch(value, /^\s*Bring\b/i)
})

test('de bringSupporters keeps the {n} placeholder and the +1 note', () => {
  assert.ok(value.includes('{n}'), 'keeps {n}')
  assert.ok(value.includes('+1'), 'keeps +1')
})

console.log(`\n${passed} passed, 0 failed`)
