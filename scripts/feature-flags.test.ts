// Self-tests for src/lib/feature-flags.ts (BUG-2612-054).
//   npx tsx scripts/feature-flags.test.ts
import assert from 'node:assert/strict'
import { isFlagOn } from '../src/lib/feature-flags'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('a flag is OFF when its env var is unset', () => {
  assert.equal(isFlagOn('CANCEL_EVENT', {}), false)
})
test("a flag is ON only for exactly '1'", () => {
  assert.equal(isFlagOn('CANCEL_EVENT', { FLAG_CANCEL_EVENT: '1' }), true)
  for (const v of ['0', 'true', 'TRUE', 'yes', '', ' 1', '1 ']) {
    assert.equal(isFlagOn('CANCEL_EVENT', { FLAG_CANCEL_EVENT: v }), false, `'${v}' must be OFF`)
  }
})
test('a NEXT_PUBLIC_ copy does not turn the flag on', () => {
  assert.equal(isFlagOn('CANCEL_EVENT', { NEXT_PUBLIC_FLAG_CANCEL_EVENT: '1' }), false)
})
test('defaults to process.env', () => {
  const prev = process.env.FLAG_CANCEL_EVENT
  process.env.FLAG_CANCEL_EVENT = '1'
  assert.equal(isFlagOn('CANCEL_EVENT'), true)
  delete process.env.FLAG_CANCEL_EVENT
  assert.equal(isFlagOn('CANCEL_EVENT'), false)
  if (prev !== undefined) process.env.FLAG_CANCEL_EVENT = prev
})

console.log(`\n${passed} passed`)
