// B5 (23 Dec 2026) - "Needs your action" at the top of every Overview.
// Pure rules only (no Prisma): the API (/api/needs-action) turns small,
// limited queries into NeedsActionSource rows; this file decides which rows
// are shown, in which list, with which single button, nearest deadline
// first. scripts/needs-action.test.ts covers every item type.
//
// Rules (dispatch B5):
//   - built only from existing data; an item is gone once done (the API
//     only selects open rows; a passed deadline drops it here);
//   - never an item from a cancelled or past event;
//   - one line per item: what, which event, deadline, ONE button;
//   - nearest deadline first; a second quieter list "Waiting on others".
import { isPastEvent } from './application-status'
import { payNowHref } from './direct-pay-honesty'
import { ARTIST_PAYMENTS_URL } from './approval-push'
import { adminQueueHref, adminQueueLines, type AdminQueueCounts, type AdminQueueSection } from './admin-queue'

export type NeedsActionKind =
  // Organiser
  | 'ORG_REVIEW_APPLICATIONS'
  | 'ORG_PAY_VENUE'
  | 'ORG_VENUE_LOST'
  | 'ORG_REFUND_BALANCE'
  | 'ORG_WAITING_VENUE'
  // Batch 4 B - an artist booked on this show asks to play another one at the same time
  | 'ORG_ANSWER_OVERLAP'
  // Artist
  | 'ARTIST_PAY_BUYIN'
  | 'ARTIST_PAY_AT_VENUE'
  | 'ARTIST_APPLICATION_REVIEW'
  // Venue owner
  | 'VENUE_ACCEPT_REQUEST'
  | 'VENUE_CONFIRM_PAYMENT'
  | 'VENUE_REFUND_BALANCE'
  // Audience
  | 'AUDIENCE_FINISH_PAYMENT'
  | 'AUDIENCE_GUEST_REQUEST'
  // Admin
  | 'ADMIN_APPROVALS'
  | 'ADMIN_GENRE_REQUESTS'
  | 'ADMIN_EVENT_NOTES'

/** Items that wait on someone else (the quieter second list). */
export const WAITING_KINDS: ReadonlySet<NeedsActionKind> = new Set<NeedsActionKind>([
  'ORG_WAITING_VENUE',
  'ARTIST_APPLICATION_REVIEW',
  'ARTIST_PAY_AT_VENUE',
])

/**
 * Refunds owed to someone else. These usually come FROM a cancelled event
 * (that is why the refund is owed), so the cancelled/past-event rule does
 * not hide them: the money is still owed until the refund goes through.
 */
export const MONEY_OWED_KINDS: ReadonlySet<NeedsActionKind> = new Set<NeedsActionKind>([
  'ORG_REFUND_BALANCE',
  'VENUE_REFUND_BALANCE',
])

export interface NeedsActionSource {
  kind: NeedsActionKind
  /** Row id (booking, performance, application...). */
  id: string
  eventId?: string | null
  eventTitle?: string | null
  eventDate?: string | Date | null
  eventStartTime?: string | null
  eventStatus?: string | null
  /** When the action must be done by (payment expiry...). */
  deadline?: string | Date | null
  /** Rupees. */
  amount?: number | null
  /** For grouped items (applications to review, approvals waiting). */
  count?: number | null
}

export interface NeedsActionItem {
  key: string
  kind: NeedsActionKind
  eventId: string | null
  eventTitle: string | null
  deadline: string | null
  amount: number | null
  count: number | null
  href: string
}

export interface NeedsActionResult {
  action: NeedsActionItem[]
  waiting: NeedsActionItem[]
  /** The menu badge: action items only. */
  count: number
}

/** Where the item's single button goes (a push for it opens the same page). */
export function needsActionHref(s: Pick<NeedsActionSource, 'kind' | 'id' | 'eventId'>): string {
  const ev = s.eventId ? encodeURIComponent(s.eventId) : ''
  switch (s.kind) {
    case 'ORG_REVIEW_APPLICATIONS':
      return ev ? `/dashboard/organiser/events/${ev}#applications` : '/dashboard/organiser'
    case 'ORG_PAY_VENUE':
      return payNowHref(s.id)
    case 'ORG_ANSWER_OVERLAP':
      return ev ? `/dashboard/organiser/events/${ev}#overlap-requests` : '/dashboard/organiser'
    case 'ORG_VENUE_LOST':
      return ev ? `/dashboard/organiser/events/${ev}/edit` : '/dashboard/organiser'
    case 'ORG_REFUND_BALANCE':
    case 'ORG_WAITING_VENUE':
      return ev ? `/dashboard/organiser/events/${ev}` : '/dashboard/organiser'
    case 'ARTIST_PAY_BUYIN':
    case 'ARTIST_PAY_AT_VENUE':
      // Same page as the approval push (lineupPush): the artist's payment card.
      return ARTIST_PAYMENTS_URL
    case 'ARTIST_APPLICATION_REVIEW':
      return '/dashboard/artist'
    case 'VENUE_ACCEPT_REQUEST':
    case 'VENUE_CONFIRM_PAYMENT':
    case 'VENUE_REFUND_BALANCE':
      return '/dashboard/venue/bookings'
    case 'AUDIENCE_FINISH_PAYMENT':
    case 'AUDIENCE_GUEST_REQUEST':
      return '/tickets'
    // 25 Dec 2026 - was '/dashboard/admin', the page the panel is on, so
    // Review did nothing. Each admin line opens its own section on the
    // Feedback page (src/lib/admin-queue.ts).
    case 'ADMIN_APPROVALS':
      return adminQueueHref('approvals')
    case 'ADMIN_GENRE_REQUESTS':
      return adminQueueHref('genre-requests')
    case 'ADMIN_EVENT_NOTES':
      return adminQueueHref('event-notes')
  }
}

const toIso = (d: string | Date | null | undefined): string | null => {
  if (!d) return null
  const t = new Date(d)
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}

/** Is this row still something to show at `now`? */
export function isOpenSource(s: NeedsActionSource, now: Date): boolean {
  if (MONEY_OWED_KINDS.has(s.kind)) return (s.amount ?? 0) > 0
  if (s.eventStatus === 'CANCELLED' || s.eventStatus === 'COMPLETED') return false
  if (s.eventDate && isPastEvent({ date: s.eventDate, startTime: s.eventStartTime }, now)) return false
  const dl = toIso(s.deadline)
  if (dl && new Date(dl).getTime() <= now.getTime()) return false
  if (s.count != null && s.count <= 0) return false
  return true
}

/** Sort key: the deadline, else the event start, else last. */
function sortKey(s: NeedsActionSource): number {
  const dl = toIso(s.deadline)
  if (dl) return new Date(dl).getTime()
  if (s.eventDate) {
    // Same instant isPastEvent uses.
    const iso = toIso(s.eventDate)
    if (iso) return new Date(iso).getTime() + 24 * 60 * 60 * 1000
  }
  return Number.MAX_SAFE_INTEGER
}

// B5 FIX-1 (23 Dec eve) - a guest request exists for the guest only while
// the host's booking is CONFIRMED (same rule as /api/companions/pending-count,
// /mine and /respond), and accepting is refused once the buyer has checked
// in. Anything else would sit in "Needs your action" for ever, with a button
// to /tickets where it is not shown.
export function isActionableGuestRequest(t: { status: string; bookingStatus: string; bookingCheckedInAt: Date | string | null }): boolean {
  return t.status === 'PENDING' && t.bookingStatus === 'CONFIRMED' && !t.bookingCheckedInAt
}

/** Prisma where for the guest requests listed (the query form of isActionableGuestRequest). */
export function guestRequestWhere(taggedUserId: string) {
  return { taggedUserId, status: 'PENDING' as const, booking: { status: 'CONFIRMED' as const, checkedInAt: null } }
}

/** Build both lists from open rows. Duplicate (kind,id) rows are kept once. */
export function buildNeedsAction(sources: NeedsActionSource[], now: Date = new Date()): NeedsActionResult {
  const seen = new Set<string>()
  const open = sources.filter((s) => {
    const key = `${s.kind}:${s.id}`
    if (seen.has(key) || !isOpenSource(s, now)) return false
    seen.add(key)
    return true
  })
  open.sort((a, b) => sortKey(a) - sortKey(b) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const toItem = (s: NeedsActionSource): NeedsActionItem => ({
    key: `${s.kind}:${s.id}`,
    kind: s.kind,
    eventId: s.eventId ?? null,
    eventTitle: s.eventTitle ?? null,
    deadline: toIso(s.deadline),
    amount: s.amount ?? null,
    count: s.count ?? null,
    href: needsActionHref(s),
  })
  const action = open.filter((s) => !WAITING_KINDS.has(s.kind)).map(toItem)
  const waiting = open.filter((s) => WAITING_KINDS.has(s.kind)).map(toItem)
  return { action, waiting, count: action.length }
}

const ADMIN_KIND: Record<AdminQueueSection, NeedsActionKind> = {
  approvals: 'ADMIN_APPROVALS',
  'genre-requests': 'ADMIN_GENRE_REQUESTS',
  'event-notes': 'ADMIN_EVENT_NOTES',
}

/** The admin's rows: one per kind with anything waiting (same counts as the Feedback page lists). */
export function adminNeedsActionSources(c: AdminQueueCounts): NeedsActionSource[] {
  return adminQueueLines(c).map((l) => ({ kind: ADMIN_KIND[l.section], id: l.section, count: l.count }))
}

/** Fill {amount} {event} {count} {deadline} in a dictionary line. */
export function fillNeedsActionText(template: string, vars: { amount?: string; event?: string; count?: number | null; deadline?: string }): string {
  return template
    .replace(/\{amount\}/g, vars.amount ?? '')
    .replace(/\{event\}/g, vars.event ?? '')
    .replace(/\{count\}/g, vars.count != null ? String(vars.count) : '')
    .replace(/\{deadline\}/g, vars.deadline ?? '')
}
