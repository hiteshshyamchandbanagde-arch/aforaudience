// BUG-2612-023 (20 Dec 2026) - what an organiser is told when admin
// reviews their event "special note", and the toast the admin sees.
// Pure module (no imports) so scripts/event-note-review.test.ts runs
// without DATABASE_URL.

/** Anchor on the Edit Event page's special-note field. */
export const SPECIAL_NOTES_ANCHOR = 'special-notes'

/** Edit Event page, scrolled to the special-note field. */
export function noteEditUrl(eventId: string): string {
  return `/dashboard/organiser/events/${eventId}/edit#${SPECIAL_NOTES_ANCHOR}`
}

export interface NoteRejectedMessage {
  title: string
  body: string
  url: string
}

/** "Your note for {event} needs changes: {reason}" - push + email text. */
export function buildNoteRejectedMessage(input: { eventId: string; eventTitle: string; reason: string }): NoteRejectedMessage {
  const title = input.eventTitle.trim() || 'your event'
  const reason = input.reason.trim()
  return {
    title: 'Special note needs changes',
    body: `Your note for ${title} needs changes: ${reason}`,
    url: noteEditUrl(input.eventId),
  }
}

/** Organiser event page (the "Note approved" status shows there). */
export function organiserEventUrl(eventId: string): string {
  return `/dashboard/organiser/events/${eventId}`
}

/**
 * Admin queue where pending special notes are reviewed. Batch 4 A1 - with
 * the section hash, so the notification opens the Event notes list
 * (unfolded and scrolled in by the page), not the top of the page.
 */
export const ADMIN_NOTES_QUEUE_URL = '/dashboard/admin/feedback#event-notes'

/**
 * GEN-2612-015 - organiser push when admin approves the note (mirrors the
 * reject push). Tap -> the organiser's event page.
 */
export function buildNoteApprovedMessage(input: { eventId: string; eventTitle: string }): NoteRejectedMessage {
  const title = input.eventTitle.trim() || 'your event'
  return {
    title: 'Note approved',
    body: `Your special note for ${title} is approved and now shows on the event page.`,
    url: organiserEventUrl(input.eventId),
  }
}

/**
 * GEN-2612-015 - admin push for every NEW pending note (event created with
 * a note, or a note genuinely changed). Tap -> the admin notes queue.
 */
export function buildNotePendingAdminMessage(input: { eventTitle: string; organiserName: string | null | undefined }): NoteRejectedMessage {
  const title = input.eventTitle.trim() || 'an event'
  // Batch 4 A2 item 5 - the title already says "New note to review"; the
  // text is just "'{event}' by {organiser}", repeated spaces collapsed
  // ("Radhe Mausami  Organisation" -> one space).
  const by = (input.organiserName || '').replace(/\s+/g, ' ').trim() || 'an organiser'
  return {
    title: 'New note to review',
    body: `'${title}' by ${by}`,
    url: ADMIN_NOTES_QUEUE_URL,
  }
}

/**
 * The admin push trigger: a save that leaves a note PENDING with text that
 * actually changed (a new note, or a new version of a pending/approved/
 * rejected one). Re-saving the same text never pushes.
 */
export function isNewPendingNote(input: { textChanged: boolean; statusAfter: string | null | undefined }): boolean {
  return input.textChanged && input.statusAfter === 'PENDING'
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Email HTML for the rejected note; organiser-supplied text is escaped. */
export function renderNoteRejectedEmailHtml(msg: NoteRejectedMessage, absoluteUrl: string): string {
  return `
      <p>${escapeHtml(msg.body)}</p>
      <p><a href="${escapeHtml(absoluteUrl)}">Edit the note</a></p>
      <p>Your note stays hidden from the event page until an admin approves the new version.</p>
    `
}

/** An event is live (publicly visible) once admin approved it. */
export function isEventLive(status: string | null | undefined): boolean {
  return status === 'APPROVED'
}

/** Toast after admin approves/rejects a special note. */
export function noteReviewToast(action: 'approve' | 'reject', eventStatus: string | null | undefined): string {
  if (action === 'reject') return 'Rejected. The organiser has been notified.'
  return isEventLive(eventStatus)
    ? 'Approved — now visible on the event page.'
    : 'Approved — it will show on the event page once the event is live.'
}
