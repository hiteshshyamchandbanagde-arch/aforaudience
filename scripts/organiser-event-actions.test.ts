// QA walkthrough 30 Nov 2026 (Hitesh) - the organiser's event page offered
// Check-In and Sales on an event still Pending (waiting on the venue
// owner), where there is nothing to check in or sell. Regression shape: on
// origin/qa both links render unconditionally, so this fails; on the
// branch they sit behind a Draft / Pending guard.
//
//   npx tsx scripts/organiser-event-actions.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('Check-In and Sales are hidden while Draft or Pending', () => {
  const src = readFileSync('src/app/dashboard/organiser/events/[id]/page.tsx', 'utf8')
  const guard = src.indexOf("{event.status !== 'DRAFT' && event.status !== 'PENDING_APPROVAL' && (")
  assert.ok(guard > 0, 'guard present')
  const checkin = src.indexOf('/checkin`}')
  const sales = src.indexOf('/sales`}')
  const close = src.indexOf('</>', guard)
  for (const [name, at] of [['checkin', checkin], ['sales', sales]] as const) {
    assert.ok(at > guard && at < close, `${name} link is inside the guard`)
  }
})

console.log(`\n${passed} passed`)
