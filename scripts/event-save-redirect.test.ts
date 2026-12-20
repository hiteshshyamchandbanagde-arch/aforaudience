// BUG-2612-022 - after Create event / Edit event save the organiser lands on
// that event's organiser page, never "/". Self-tests for
// src/lib/event-save-redirect.ts plus source checks on both forms. Run with:
//
//   npx tsx scripts/event-save-redirect.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createdEventId, eventSavedPath } from '../src/lib/event-save-redirect'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('event id -> that event organiser page', () => {
  assert.equal(eventSavedPath('cmabc123'), '/dashboard/organiser/events/cmabc123')
})

test('missing/blank/non-string id -> organiser dashboard, never "/"', () => {
  for (const bad of [undefined, null, '', '   ', 42, {}]) {
    const p = eventSavedPath(bad)
    assert.equal(p, '/dashboard/organiser')
    assert.notEqual(p, '/')
  }
})

test('id is URL-encoded', () => {
  assert.equal(eventSavedPath('a/b'), '/dashboard/organiser/events/a%2Fb')
})

test('createdEventId reads the POST body (event or { event })', () => {
  assert.equal(createdEventId({ id: 'ev1', title: 'x' }), 'ev1')
  assert.equal(createdEventId({ event: { id: 'ev2' } }), 'ev2')
  assert.equal(createdEventId({}), null)
  assert.equal(createdEventId(null), null)
})

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
for (const p of ['src/app/dashboard/organiser/events/create/page.tsx', 'src/app/dashboard/organiser/events/[id]/edit/page.tsx']) {
  test(`${p} lands via eventSavedPath and never pushes "/"`, () => {
    const src = read(p)
    assert.match(src, /from '@\/lib\/event-save-redirect'/)
    assert.match(src, /router\.push\((eventSavedPath\(|savedPath\))/)
    if (/router\.push\(savedPath\)/.test(src)) assert.match(src, /const savedPath = eventSavedPath\(/)
    assert.doesNotMatch(src, /router\.(push|replace)\(\s*['"`]\/['"`]\s*\)/)
  })
}

console.log(`\n${passed} passed`)
