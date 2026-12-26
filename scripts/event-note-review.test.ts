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
  buildNoteApprovedMessage,
  buildNotePendingAdminMessage,
  isNewPendingNote,
  ADMIN_NOTES_QUEUE_URL,
} from '../src/lib/event-note-review'
import { readFileSync } from 'node:fs'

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

// GEN-2612-015 - note approve push (organiser) + new pending note push (admin).
// On origin/qa these builders don't exist, so this file fails there.
test('approve push names the event, taps to the organiser event page', () => {
  const m = buildNoteApprovedMessage({ eventId: 'ev1', eventTitle: '  Radhe Open Mic Jan ' })
  assert.equal(m.title, 'Note approved')
  assert.equal(m.body, 'Your special note for Radhe Open Mic Jan is approved and now shows on the event page.')
  assert.equal(m.url, '/dashboard/organiser/events/ev1')
  assert.match(buildNoteApprovedMessage({ eventId: 'e', eventTitle: ' ' }).body, /your event/)
})

test('admin push names event and organiser, taps to the notes queue', () => {
  const m = buildNotePendingAdminMessage({ eventTitle: 'Radhe Open Mic Jan', organiserName: 'Omkar Events' })
  assert.equal(m.title, 'New note to review')
  // Batch 4 A2 item 5 - the text no longer repeats the title.
  assert.equal(m.body, "'Radhe Open Mic Jan' by Omkar Events")
  assert.doesNotMatch(m.body, /New note to review/)
  assert.equal(m.url, ADMIN_NOTES_QUEUE_URL)
  // Batch 4 A1 - the tap opens the Event notes section, not the page top.
  assert.equal(m.url, '/dashboard/admin/feedback#event-notes')
  assert.match(buildNotePendingAdminMessage({ eventTitle: '', organiserName: null }).body, /'an event' by an organiser/)
})

test('admin push: repeated spaces in the organiser name collapse (the QA case)', () => {
  const m = buildNotePendingAdminMessage({ eventTitle: '2026 farewell Open mic', organiserName: 'Radhe Mausami  Organisation' })
  assert.equal(m.title, 'New note to review')
  assert.equal(m.body, "'2026 farewell Open mic' by Radhe Mausami Organisation")
  assert.equal(buildNotePendingAdminMessage({ eventTitle: 'X', organiserName: '  A \t  B  ' }).body, "'X' by A B")
})

test('admin push only for a changed note that is pending', () => {
  assert.equal(isNewPendingNote({ textChanged: true, statusAfter: 'PENDING' }), true)
  assert.equal(isNewPendingNote({ textChanged: false, statusAfter: 'PENDING' }), false)
  assert.equal(isNewPendingNote({ textChanged: true, statusAfter: 'NONE' }), false)
})

test('routes send the approve push and the admin pending push', () => {
  const admin = readFileSync('src/app/api/admin/event-notes/route.ts', 'utf8')
  assert.match(admin, /buildNoteApprovedMessage/)
  assert.match(readFileSync('src/app/api/events/route.ts', 'utf8'), /buildNotePendingAdminMessage/)
  assert.match(readFileSync('src/app/api/events/[id]/route.ts', 'utf8'), /buildNotePendingAdminMessage/)
  assert.match(readFileSync('src/app/dashboard/organiser/events/[id]/page.tsx', 'utf8'), /data-afa-note-approved-banner/)
})

console.log(`\n${passed} passed`)
