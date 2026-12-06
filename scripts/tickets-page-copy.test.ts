// QA walkthrough 30 Nov 2026 (Hitesh) - My Tickets told a confirmed
// pay-at-entry ticket holder "Reserved bookings need to be paid to lock in
// your seats", and the ticket repeated "AFA doesn't collect" twice.
// Regression shape: on origin/qa the subtitle renders unconditionally and
// both lines are present, so this fails; on the branch it passes.
//
//   npx tsx scripts/tickets-page-copy.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const src = readFileSync('src/app/tickets/page.tsx', 'utf8')

test('"Reserved bookings need to be paid" is visible only with a live unpaid reservation', () => {
  const at = src.indexOf('{tr.ticketsPage.pageSubtitle}')
  assert.ok(at > 0)
  const before = src.slice(Math.max(0, at - 700), at)
  assert.match(before, /const hasUnpaidHold = bookings\.some\(\(b\) => effectiveStatus\(b\) === 'PENDING'\)/)
  // Hidden (not removed) otherwise, so the layout below never moves.
  assert.match(before, /visibility: hasUnpaidHold \? 'visible' : 'hidden'/)
  assert.match(before, /aria-hidden=\{hasUnpaidHold \? undefined : true\}/)
})

test('pay-at-entry ticket has one "AFA doesn\'t collect" line, not two', () => {
  assert.ok(!src.includes('{tr.payAtEntry.noCollect}'), 'duplicate noCollect line removed')
  assert.ok(src.includes('{tr.payAtEntry.payAtVenueLine}'), 'the one disclosure line stays')
})

console.log(`\n${passed} passed`)
