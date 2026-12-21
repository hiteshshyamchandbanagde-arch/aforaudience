// BUG-2612-032 - every toast showed twice ("Event saved." x2, "Submitted -
// waiting on the venue owner..." x2). ToastProvider now never adds a toast
// whose text and kind are already on screen. Unit checks for the rule plus
// a source check that showToast goes through it.
//
//   npx tsx scripts/toast-dedupe.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDuplicateToast } from '../src/lib/toast-dedupe'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const saved = { message: 'Event saved.', kind: 'success' }

test('the same text + kind already showing is a duplicate', () => {
  assert.equal(isDuplicateToast([saved], { ...saved }), true)
})

test('nothing showing: not a duplicate', () => {
  assert.equal(isDuplicateToast([], saved), false)
})

test('same text, different kind is a different toast', () => {
  assert.equal(isDuplicateToast([saved], { message: 'Event saved.', kind: 'error' }), false)
})

test('different text is a different toast', () => {
  assert.equal(isDuplicateToast([saved], { message: 'Submitted - waiting on the venue owner to confirm the booking.', kind: 'success' }), false)
})

test('two showToast calls with one message leave one toast (the provider updater)', () => {
  // Mirrors ToastProvider.showToast's state update.
  type T = { id: number; message: string; kind: string }
  const add = (prev: T[], id: number, message: string, kind: string) =>
    isDuplicateToast(prev, { message, kind }) ? prev : [...prev, { id, message, kind }]
  let state: T[] = []
  state = add(state, 1, 'Event saved.', 'success')
  state = add(state, 2, 'Event saved.', 'success')
  assert.equal(state.filter((t) => t.message === 'Event saved.').length, 1)
})

test('ToastProvider.showToast drops duplicates through isDuplicateToast', () => {
  const src = readFileSync(join(__dirname, '..', 'src/components/Toast.tsx'), 'utf8')
  const body = src.slice(src.indexOf('const showToast = useCallback('), src.indexOf('const dismiss ='))
  assert.match(body, /isDuplicateToast\(prev, \{ message, kind \}\)/)
})

console.log(`\n${passed} passed`)
