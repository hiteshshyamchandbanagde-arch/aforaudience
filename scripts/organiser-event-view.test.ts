// B6 item 5 - cancelled event: no Edit, Share Poster or Choose another
// venue, a refund summary instead. Draft: no Share Poster. Run with:
//
//   npx tsx scripts/organiser-event-view.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { organiserEventView, refundSummary } from '../src/lib/organiser-event-view'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('cancelled: Edit, poster and Choose another venue hidden; refund summary shown', () => {
  assert.deepEqual(organiserEventView('CANCELLED'), { showEdit: false, showSharePoster: false, showChooseAnotherVenue: false, showRefundSummary: true })
})

test('draft: no Share Poster, Edit still there', () => {
  const v = organiserEventView('DRAFT')
  assert.equal(v.showSharePoster, false)
  assert.equal(v.showEdit, true)
  assert.equal(v.showRefundSummary, false)
})

test('live statuses keep everything', () => {
  for (const s of ['PENDING_APPROVAL', 'APPROVED', 'COMPLETED']) {
    assert.deepEqual(organiserEventView(s), { showEdit: true, showSharePoster: true, showChooseAnotherVenue: true, showRefundSummary: false }, s)
  }
})

test('refundSummary counts cancelled + refunded tickets and sums refunds', () => {
  const s = refundSummary(
    [
      { status: 'REFUNDED', totalAmount: 420, refundAmount: 420 },
      { status: 'REFUNDED', totalAmount: 210, refundAmount: 210.5 },
      { status: 'CANCELLED', totalAmount: 0, refundAmount: 0 },
      { status: 'CONFIRMED', totalAmount: 100, refundAmount: null },
    ],
    { count: 1, paise: 10000 },
  )
  assert.equal(s.ticketsCancelled, 3)
  assert.deepEqual(s.refunded, { count: 2, amount: 630.5 })
  assert.deepEqual(s.pending, { count: 1, paise: 10000 })
})

test('page wires the view: Edit, poster, choose-venue guarded; summary rendered', () => {
  const src = read('src/app/dashboard/organiser/events/[id]/page.tsx')
  assert.match(src, /const view = organiserEventView\(event\.status\)/)
  assert.match(src, /\{view\.showEdit && \(\s*<Link\s+data-afa-edit-event/)
  assert.match(src, /\{view\.showSharePoster && \(/)
  assert.match(src, /chooseVenueHref=\{view\.showChooseAnotherVenue \?/)
  assert.match(src, /data-afa-refund-summary/)
  assert.match(read('src/app/api/events/[id]/owner/route.ts'), /cancellationSummary/)
})

console.log(`\n${passed} passed`)
