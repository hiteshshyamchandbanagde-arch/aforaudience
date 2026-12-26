// 25 Dec 2026 (admin "Review" does nothing, item 1) - what the admin can
// really act on, ONE place for the lists on /dashboard/admin/feedback
// (/api/admin/approvals, /genre-requests, /event-notes), the "Needs your
// action" lines (/api/needs-action) and the Command Center rows
// (/api/admin/command-center), so the number always equals what the page
// shows.
//
// Not counted: Event.status = PENDING_APPROVAL. Those events wait for a
// VENUE OWNER to accept the booking; the admin has nothing to approve
// there (on QA that alone made "3 approvals waiting" while the page showed
// none). scripts/admin-queue.test.ts covers it.
//
// Pure (no Prisma import) so the self-test runs in plain tsx; callers pass
// their Prisma client.

/** Section ids on /dashboard/admin/feedback, in page order. */
export type AdminQueueSection = 'approvals' | 'genre-requests' | 'event-notes'
export const ADMIN_QUEUE_SECTIONS: readonly AdminQueueSection[] = ['approvals', 'genre-requests', 'event-notes']

export const ADMIN_QUEUE_PAGE = '/dashboard/admin/feedback'

/** Where each list's rows come from (same `where` for the list and the count). */
export const ADMIN_QUEUE_WHERE = {
  organisers: { isApproved: false },
  venueOwners: { isApproved: false },
  genreRequests: { status: 'PENDING' as const },
  // Batch 4 A2 item 2: a cancelled show's note no longer waits for anyone.
  eventNotes: { specialNotesStatus: 'PENDING' as const, status: { not: 'CANCELLED' as const } },
}

/** PATCH answer for a note whose show was cancelled after the page loaded. */
export const CANCELLED_NOTE_ERROR = 'This show was cancelled, so its note no longer needs a review.'

export interface AdminQueueCounts {
  organisers: number
  venueOwners: number
  genreRequests: number
  eventNotes: number
}

/** The slice of the Prisma client the counts need. */
export interface AdminQueueDb {
  organiser: { count(args: { where: typeof ADMIN_QUEUE_WHERE.organisers }): Promise<number> }
  venueOwner: { count(args: { where: typeof ADMIN_QUEUE_WHERE.venueOwners }): Promise<number> }
  genreRequest: { count(args: { where: typeof ADMIN_QUEUE_WHERE.genreRequests }): Promise<number> }
  event: { count(args: { where: typeof ADMIN_QUEUE_WHERE.eventNotes }): Promise<number> }
}

export async function countAdminQueue(db: AdminQueueDb): Promise<AdminQueueCounts> {
  const [organisers, venueOwners, genreRequests, eventNotes] = await Promise.all([
    db.organiser.count({ where: ADMIN_QUEUE_WHERE.organisers }),
    db.venueOwner.count({ where: ADMIN_QUEUE_WHERE.venueOwners }),
    db.genreRequest.count({ where: ADMIN_QUEUE_WHERE.genreRequests }).catch(() => 0),
    db.event.count({ where: ADMIN_QUEUE_WHERE.eventNotes }).catch(() => 0),
  ])
  return { organisers, venueOwners, genreRequests, eventNotes }
}

/** One line per kind that has anything waiting, in page order. */
export function adminQueueLines(c: AdminQueueCounts): { section: AdminQueueSection; count: number }[] {
  const all: { section: AdminQueueSection; count: number }[] = [
    { section: 'approvals', count: c.organisers + c.venueOwners },
    { section: 'genre-requests', count: c.genreRequests },
    { section: 'event-notes', count: c.eventNotes },
  ]
  return all.filter((l) => l.count > 0)
}

/** The Review link for a section: the page, scrolled to (and unfolding) it. */
export function adminQueueHref(section: AdminQueueSection): string {
  return `${ADMIN_QUEUE_PAGE}#${section}`
}

/** A URL hash ('#event-notes') to a section id, or null. */
export function sectionFromHash(hash: string | null | undefined): AdminQueueSection | null {
  const h = (hash || '').replace(/^#/, '')
  return (ADMIN_QUEUE_SECTIONS as readonly string[]).includes(h) ? (h as AdminQueueSection) : null
}
