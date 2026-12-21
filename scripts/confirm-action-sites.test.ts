// BUG-2612-035 - wiring: every approve / reject / accept / decline handler
// asks in the in-app dialog (useConfirm / usePrompt) BEFORE its request.
// A new site, or a handler that loses its confirm, fails here. Run with tsx:
//
//   npx tsx scripts/confirm-action-sites.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

/** The handler's body: from `const <name> = async` to the next request call. */
function beforeRequest(src: string, handler: string): string {
  const start = src.indexOf(`const ${handler} = async`)
  assert.ok(start >= 0, `${handler} exists`)
  const fetchAt = src.indexOf('fetch(', start)
  assert.ok(fetchAt > start, `${handler} sends a request`)
  return src.slice(start, fetchAt)
}

const SITES: Array<{ file: string; handler: string; ask: RegExp }> = [
  { file: 'src/app/dashboard/admin/feedback/page.tsx', handler: 'actOnApproval', ask: /await confirm\(adminApprovalConfirm\(/ },
  { file: 'src/app/dashboard/admin/feedback/page.tsx', handler: 'actOnGenreRequest', ask: /await confirm\(adminGenreConfirm\(/ },
  { file: 'src/app/dashboard/admin/feedback/page.tsx', handler: 'actOnEventNote', ask: /await confirm\(adminNoteConfirm\('approve'[\s\S]*await prompt\(\{ \.\.\.adminNoteConfirm\('reject'/ },
  { file: 'src/app/dashboard/organiser/events/[id]/page.tsx', handler: 'reviewApplication', ask: /await confirmAction\(localisedConfirm\(/ },
  { file: 'src/app/dashboard/venue-requests/page.tsx', handler: 'act', ask: /await confirmAction\(localisedConfirm\(/ },
  { file: 'src/app/dashboard/venue/bookings/page.tsx', handler: 'respond', ask: /await confirmAction\(localisedConfirm\(/ },
  { file: 'src/app/dashboard/artist/page.tsx', handler: 'respondToTourInvite', ask: /await confirm\(localisedConfirm\(/ },
  { file: 'src/app/tickets/page.tsx', handler: 'respondToTag', ask: /await confirm\(localisedConfirm\(/ },
]

for (const s of SITES) {
  test(`${s.file} ${s.handler} asks before its request`, () => {
    assert.match(beforeRequest(read(s.file), s.handler), s.ask)
  })
}

test('no native window.confirm on these pages', () => {
  for (const f of new Set(SITES.map((s) => s.file))) assert.doesNotMatch(read(f), /window\.confirm\(/, f)
})

console.log(`\n${passed} passed`)
