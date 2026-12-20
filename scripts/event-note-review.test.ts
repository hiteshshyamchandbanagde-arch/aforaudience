// BUG-2612-023 - self-tests for src/lib/event-note-review.ts (rejected
// special-note notice + admin review toasts). Run with tsx:
//
//   npx tsx scripts/event-note-review.test.ts
import assert from 'node:assert/strict'
import {
  buildNoteRejectedMessage,
  noteEditUrl,
  noteReviewToast,
  renderNoteRejectedEmailHtml,
  isEventLive,
} from '../src/lib/event-note-review'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('edit link points at the special-note field', () => {
  assert.equal(noteEditUrl('ev1'), '/dashboard/organiser/events/ev1/edit#special-notes')
})

test('rejected message names the event and the reason', () => {
  const m = buildNoteRejectedMessage({ eventId: 'ev1', eventTitle: 'Open Mic Night', reason: '  No phone numbers please ' })
  assert.equal(m.body, 'Your note for Open Mic Night needs changes: No phone numbers please')
  assert.equal(m.url, '/dashboard/organiser/events/ev1/edit#special-notes')
  assert.ok(m.title.length > 0 && m.title.length <= 40, 'push title stays short')
})

test('blank event title falls back to a readable phrase', () => {
  const m = buildNoteRejectedMessage({ eventId: 'ev2', eventTitle: '   ', reason: 'Too long' })
  assert.equal(m.body, 'Your note for your event needs changes: Too long')
})

test('email html escapes organiser/admin text', () => {
  const m = buildNoteRejectedMessage({ eventId: 'e', eventTitle: '<b>Gig</b>', reason: 'a & "b"' })
  const html = renderNoteRejectedEmailHtml(m, 'https://x.test/dashboard/organiser/events/e/edit#special-notes')
  assert.ok(!html.includes('<b>Gig</b>'))
  assert.ok(html.includes('&lt;b&gt;Gig&lt;/b&gt;'))
  assert.ok(html.includes('a &amp; &quot;b&quot;'))
  assert.ok(html.includes('href="https://x.test/dashboard/organiser/events/e/edit#special-notes"'))
})

test('reject toast says the organiser was notified', () => {
  assert.equal(noteReviewToast('reject', 'APPROVED'), 'Rejected. The organiser has been notified.')
  assert.equal(noteReviewToast('reject', 'DRAFT'), 'Rejected. The organiser has been notified.')
})

test('approve toast on a live event', () => {
  assert.equal(noteReviewToast('approve', 'APPROVED'), 'Approved — now visible on the event page.')
})

test('approve toast on an event that is not live yet', () => {
  for (const s of ['DRAFT', 'PENDING_APPROVAL', 'CANCELLED', 'COMPLETED', null, undefined]) {
    assert.equal(noteReviewToast('approve', s), 'Approved — it will show on the event page once the event is live.', String(s))
  }
})

test('only APPROVED counts as live', () => {
  assert.equal(isEventLive('APPROVED'), true)
  assert.equal(isEventLive('DRAFT'), false)
  assert.equal(isEventLive(undefined), false)
})

console.log(`\n${passed} passed`)
