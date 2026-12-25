// Batch 4 part B (25 Dec 2026) - overlapping artist bookings, pure rules.
// An artist may take an overlapping show only when the already-booked
// organiser approves. The artist gives two times (leave the earlier show,
// arrive at the later one); no answer within 24 hours means no.
// Pure (no prisma) so it is self-tested in scripts/artist-overlap.test.ts.
// Show windows come from venue-slot's bookingWindow (real IST start/end,
// past midnight, back-to-back is not an overlap).
import { bookingWindow, windowsOverlap, type SlotWindow } from '@/lib/venue-slot'

const IST_OFFSET_MS = 330 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

export const ARTIST_OVERLAP = 'ARTIST_OVERLAP'
export const OVERLAP_ANSWER_HOURS = 24
export const OVERLAP_TRAVEL_HINT = '30 minutes to travel'
export const INVITE_OVERLAP_MESSAGE = 'This artist has another show at that time. Ask them to apply, so they can say when they are free.'
export const APPROVE_OVERLAP_MESSAGE = 'This artist has another show at that time and its organiser has not said yes.'

/** Event statuses whose performances never block. */
export const NON_BLOCKING_EVENT_STATUSES = ['CANCELLED', 'COMPLETED', 'DRAFT'] as const

export type OverlapShow = {
  id: string
  date: Date | string
  startTime?: string | null
  endTime?: string | null
  status?: string
}

export type OverlapPerformance = { id: string; cancelledAt: Date | string | null; event: OverlapShow }

/** The show's real [start, end) window in epoch ms. */
export function showWindow(ev: OverlapShow): SlotWindow {
  return bookingWindow({ fromDate: ev.date, toDate: ev.date, event: ev })
}

/**
 * The artist's other performances that block `target`: not cancelled, on an
 * event that is not CANCELLED / COMPLETED / DRAFT, and overlapping in time.
 * A pending application is not a performance, so it blocks nothing.
 */
export function blockingPerformances<P extends OverlapPerformance>(target: OverlapShow, perfs: P[]): P[] {
  const w = showWindow(target)
  return perfs.filter(
    (p) =>
      p.event.id !== target.id &&
      p.cancelledAt == null &&
      !(NON_BLOCKING_EVENT_STATUSES as readonly string[]).includes(String(p.event.status ?? '')) &&
      windowsOverlap(w, showWindow(p.event))
  )
}

/** The two shows in the order of the evening (earlier start first; tie: the booked one first). */
export function eveningOrder<T extends OverlapShow>(booked: T, fresh: T): { earlier: T; later: T; bookedIsEarlier: boolean } {
  const b = showWindow(booked).start
  const n = showWindow(fresh).start
  const bookedIsEarlier = b <= n
  return bookedIsEarlier ? { earlier: booked, later: fresh, bookedIsEarlier } : { earlier: fresh, later: booked, bookedIsEarlier }
}

export type TimesError = 'LEAVE_OUTSIDE_EARLIER' | 'ARRIVE_OUTSIDE_LATER' | 'ARRIVE_BEFORE_LEAVE' | 'INVALID_TIME'

/**
 * Checks the two times against the two shows in evening order: leaving
 * inside the earlier show, arriving inside the later show, and arriving not
 * before leaving. Inside = start <= t <= end. Null when fine.
 */
export function checkOverlapTimes(
  booked: OverlapShow,
  fresh: OverlapShow,
  leaveAt: Date | string | number,
  arriveAt: Date | string | number
): TimesError | null {
  const l = new Date(leaveAt).getTime()
  const a = new Date(arriveAt).getTime()
  if (!Number.isFinite(l) || !Number.isFinite(a)) return 'INVALID_TIME'
  const { earlier, later } = eveningOrder(booked, fresh)
  const e = showWindow(earlier)
  const lw = showWindow(later)
  if (l < e.start || l > e.end) return 'LEAVE_OUTSIDE_EARLIER'
  if (a < lw.start || a > lw.end) return 'ARRIVE_OUTSIDE_LATER'
  if (a < l) return 'ARRIVE_BEFORE_LEAVE'
  return null
}

export const TIMES_ERROR_TEXT: Record<TimesError, string> = {
  LEAVE_OUTSIDE_EARLIER: 'The time you leave must be during the earlier show.',
  ARRIVE_OUTSIDE_LATER: 'The time you arrive must be during the later show.',
  ARRIVE_BEFORE_LEAVE: 'You can\'t arrive before you leave.',
  INVALID_TIME: 'Enter both times.',
}

/** 24 hours after asking, or the start of the earlier show if that is sooner. */
export function overlapExpiresAt(askedAt: Date, booked: OverlapShow, fresh: OverlapShow): Date {
  const { earlier } = eveningOrder(booked, fresh)
  const limit = askedAt.getTime() + OVERLAP_ANSWER_HOURS * HOUR_MS
  return new Date(Math.min(limit, showWindow(earlier).start))
}

export type OverlapStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'WITHDRAWN' | 'EXPIRED'

/** The status a reader sees: a PENDING row past expiresAt reads EXPIRED (no job needed). */
export function effectiveOverlapStatus(r: { status: string; expiresAt: Date | string }, now: Date): OverlapStatus {
  if (r.status === 'PENDING' && new Date(r.expiresAt).getTime() <= now.getTime()) return 'EXPIRED'
  return r.status as OverlapStatus
}

export type OverlapRequestLite = {
  id?: string
  blockingPerformanceId: string
  status: string
  expiresAt: Date | string
  leaveAt: Date | string | number
  arriveAt: Date | string | number
  createdAt?: Date | string
}

/**
 * The latest request for one blocking performance (newest createdAt first,
 * else the last in the list).
 */
export function latestRequestFor<R extends OverlapRequestLite>(perfId: string, requests: R[]): R | null {
  const rows = requests.filter((r) => r.blockingPerformanceId === perfId)
  if (rows.length === 0) return null
  return rows.reduce((best, r) =>
    r.createdAt && best.createdAt && new Date(r.createdAt).getTime() < new Date(best.createdAt).getTime() ? best : r
  )
}

/**
 * An APPROVED request counts only while its times still fit both shows as
 * they are now: a show that moved so that the times no longer fit needs a
 * new yes (checked again at approval).
 */
export function approvalStillCounts(r: OverlapRequestLite, booked: OverlapShow, fresh: OverlapShow, now: Date): boolean {
  if (effectiveOverlapStatus(r, now) !== 'APPROVED') return false
  return checkOverlapTimes(booked, fresh, r.leaveAt, r.arriveAt) === null
}

export type GateResult =
  | { ok: true }
  | { ok: false; code: typeof ARTIST_OVERLAP; missing: string[] }

/**
 * The gate: every blocking performance needs an APPROVED request whose
 * times still fit. `blocking` are the artist's blocking performances for
 * `fresh` (blockingPerformances). Several blocking shows: all need a yes.
 */
export function overlapGate(
  fresh: OverlapShow,
  blocking: OverlapPerformance[],
  requests: OverlapRequestLite[],
  now: Date
): GateResult {
  const missing: string[] = []
  for (const p of blocking) {
    const r = latestRequestFor(p.id, requests)
    if (!r || !approvalStillCounts(r, p.event, fresh, now)) missing.push(p.id)
  }
  return missing.length === 0 ? { ok: true } : { ok: false, code: ARTIST_OVERLAP, missing }
}

/** After a no (declined or expired) the artist may ask again only with different times. */
export function canAskAgain(
  prev: { status: string; expiresAt: Date | string; leaveAt: Date | string | number; arriveAt: Date | string | number } | null,
  leaveAt: Date | string | number,
  arriveAt: Date | string | number,
  now: Date
): boolean {
  if (!prev) return true
  const st = effectiveOverlapStatus(prev, now)
  if (st === 'PENDING' || st === 'WITHDRAWN' || st === 'APPROVED') return true
  return (
    new Date(prev.leaveAt).getTime() !== new Date(leaveAt).getTime() ||
    new Date(prev.arriveAt).getTime() !== new Date(arriveAt).getTime()
  )
}

// ---- Text (every time is am/pm, India time) ----

/** "7:45 pm" in India time, whatever the machine's time zone. */
export function formatAmPm(t: Date | string | number): string {
  const d = new Date(new Date(t).getTime() + IST_OFFSET_MS)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** An "HH:MM" (India time, as stored on an event) as "7:00 pm". */
export function hhmmAmPm(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm)
  if (!m) return hhmm
  const h = Number(m[1])
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`
}

/** The epoch ms of "HH:MM" India time inside a show's window (past midnight goes to the next day). */
export function timeInShow(ev: OverlapShow, hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null
  const w = showWindow(ev)
  const startIst = new Date(w.start + IST_OFFSET_MS)
  const dayStart = w.start - (startIst.getUTCHours() * 60 + startIst.getUTCMinutes()) * 60_000
  let t = dayStart + (Number(m[1]) * 60 + Number(m[2])) * 60_000
  if (t < w.start) t += 24 * HOUR_MS
  return t
}

export type TimelineShow = OverlapShow & { title?: string | null; area?: string | null; mine: boolean }

/**
 * The shared timeline, the same for both organisers (and the artist):
 * "Show 1: 6:00 pm to 8:00 pm, Kothrud. Leaves at 7:45 pm. Arrives at
 * 8:15 pm. Show 2: 7:00 pm to 9:00 pm, Baner." The viewer's own show
 * carries its name and "your show"; the other one only time and area.
 * `mine` decides that, so a caller must never pass the other show's title.
 */
export function overlapTimelineLines(
  a: TimelineShow,
  b: TimelineShow,
  leaveAt: Date | string | number,
  arriveAt: Date | string | number
): string[] {
  const { earlier, later } = eveningOrder(a, b)
  const label = (s: TimelineShow, n: number) => {
    const w = showWindow(s)
    const when = `${formatAmPm(w.start)} to ${formatAmPm(w.end)}`
    const area = s.area ? `, ${s.area}` : ''
    const name = s.mine && s.title ? ` (${s.title}, your show)` : ''
    return `Show ${n}${name}: ${when}${area}.`
  }
  return [label(earlier, 1), `Leaves at ${formatAmPm(leaveAt)}.`, `Arrives at ${formatAmPm(arriveAt)}.`, label(later, 2)]
}

/**
 * The push to the already-booked organiser (A) holds the time that matters
 * to A: when the artist arrives at A's show (A's show is the later one) or
 * leaves it (A's show is the earlier one).
 */
export function overlapAskPush(
  artistName: string,
  booked: OverlapShow,
  fresh: OverlapShow,
  leaveAt: Date | string | number,
  arriveAt: Date | string | number,
  expiresAt: Date | string | number,
  now: Date
): { title: string; body: string } {
  const { bookedIsEarlier } = eveningOrder(booked, fresh)
  const w = showWindow(booked)
  const line = bookedIsEarlier
    ? `${artistName} leaves your show at ${formatAmPm(leaveAt)} (ends ${formatAmPm(w.end)})`
    : `${artistName} arrives at your show at ${formatAmPm(arriveAt)} (starts ${formatAmPm(w.start)})`
  return { title: 'Artist has another show', body: `${line}. Answer by ${answerByText(expiresAt, now)}.` }
}

export const OVERLAP_STATUS_TEXT: Record<OverlapStatus, string> = {
  PENDING: 'Waiting',
  APPROVED: 'Approved',
  DECLINED: 'Not approved',
  EXPIRED: 'No answer',
  WITHDRAWN: 'Withdrawn',
}

/** Why Approve is disabled for the new organiser (B), or null when it may approve. */
export function approveBlockedReason(st: OverlapStatus | null): string | null {
  if (st === null || st === 'APPROVED') return null
  if (st === 'PENDING') return 'Waiting for the other organiser.'
  if (st === 'DECLINED') return 'The other organiser said no.'
  if (st === 'EXPIRED') return 'The other organiser did not answer in time.'
  return 'The artist withdrew the request.'
}

/**
 * The area shown for the other organiser's show: the address part just
 * before the city (e.g. "Kothrud" in "12 Lane 5, Kothrud, Pune 411038"),
 * else the city. Never the show's name.
 */
export function overlapArea(venue: { address?: string | null; city?: string | null; state?: string | null } | null | undefined): string {
  if (!venue) return ''
  const city = String(venue.city ?? '').trim()
  const drop = [city, String(venue.state ?? '').trim(), 'india'].filter(Boolean).map((x) => x.toLowerCase())
  const parts = String(venue.address ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/\d{6}/.test(p) && !drop.some((d) => p.toLowerCase() === d || p.toLowerCase().startsWith(`${d} `)))
  const last = parts.length > 1 ? parts[parts.length - 1] : ''
  return last && !/^\d/.test(last) ? last : city
}

export type OverlapTimesInput = Record<string, { leave: string; arrive: string }>

/** Reads the artist's times (HH:MM India time per blocking performance id) from a request body. */
export function parseOverlapTimes(raw: unknown): OverlapTimesInput {
  const out: OverlapTimesInput = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === 'object' && typeof (v as any).leave === 'string' && typeof (v as any).arrive === 'string') {
      out[k] = { leave: (v as any).leave, arrive: (v as any).arrive }
    }
  }
  return out
}

/** HH:MM inputs to instants: leave in the earlier show, arrive in the later one. */
export function resolveOverlapTimes(
  booked: OverlapShow,
  fresh: OverlapShow,
  t: { leave: string; arrive: string }
): { leaveAt: Date; arriveAt: Date } | { error: TimesError } {
  const { earlier, later } = eveningOrder(booked, fresh)
  const l = timeInShow(earlier, t.leave)
  const a = timeInShow(later, t.arrive)
  if (l === null || a === null) return { error: 'INVALID_TIME' }
  const err = checkOverlapTimes(booked, fresh, l, a)
  return err ? { error: err } : { leaveAt: new Date(l), arriveAt: new Date(a) }
}

export type TimelineView = {
  shows: Array<{ n: 1 | 2; start: string; end: string; area: string; title: string | null; mine: boolean }>
  leaveAt: string
  arriveAt: string
}

/**
 * The shared timeline as data, for screens that format it in the viewer's
 * language: both shows in evening order with start, end and area; the
 * viewer's own show also carries its title, the other one never does.
 */
export function overlapTimelineView(a: TimelineShow, b: TimelineShow, leaveAt: Date | string | number, arriveAt: Date | string | number): TimelineView {
  const { earlier, later } = eveningOrder(a, b)
  const show = (s: TimelineShow, n: 1 | 2) => {
    const w = showWindow(s)
    return { n, start: new Date(w.start).toISOString(), end: new Date(w.end).toISOString(), area: s.area ?? '', title: s.mine ? (s.title ?? null) : null, mine: s.mine }
  }
  return { shows: [show(earlier, 1), show(later, 2)], leaveAt: new Date(leaveAt).toISOString(), arriveAt: new Date(arriveAt).toISOString() }
}

// ---- Batch 4 B2 (25 Dec 2026) ----

/** Application statuses that are still open: the artist may still be confirmed. */
export const OPEN_APPLICATION_STATUSES = ['PENDING', 'WAITLISTED'] as const

export function isOpenApplication(status: string | null | undefined): boolean {
  return (OPEN_APPLICATION_STATUSES as readonly string[]).includes(String(status ?? ''))
}

/** NEEDS_TIMES: booked elsewhere since applying, no request asks yet. MOVED: a yes whose times no longer fit. */
export type OverlapGapStatus = 'NEEDS_TIMES' | 'MOVED'

/**
 * B2 item 1 - an open (PENDING or WAITLISTED) application whose blocking
 * performances have no request that still counts: none or only WITHDRAWN
 * (NEEDS_TIMES), or an APPROVED one whose times no longer fit the shows as
 * they are now (MOVED). A request waiting, declined or expired still
 * counts (it has its own status). Nothing for a closed application.
 */
export function overlapGaps<P extends OverlapPerformance>(
  applicationStatus: string,
  fresh: OverlapShow,
  blocking: P[],
  requests: OverlapRequestLite[],
  now: Date
): Array<{ perf: P; status: OverlapGapStatus }> {
  if (!isOpenApplication(applicationStatus)) return []
  const out: Array<{ perf: P; status: OverlapGapStatus }> = []
  for (const p of blocking) {
    const r = latestRequestFor(p.id, requests)
    const st = r ? effectiveOverlapStatus(r, now) : null
    if (!r || st === 'WITHDRAWN') out.push({ perf: p, status: 'NEEDS_TIMES' })
    else if (st === 'APPROVED' && !approvalStillCounts(r, p.event, fresh, now)) out.push({ perf: p, status: 'MOVED' })
  }
  return out
}

/** The artist's card status for one request: an APPROVED yes whose times no longer fit reads MOVED. */
export function artistRequestStatus(r: OverlapRequestLite, booked: OverlapShow, fresh: OverlapShow, now: Date): OverlapStatus | 'MOVED' {
  const st = effectiveOverlapStatus(r, now)
  if (st === 'APPROVED' && !approvalStillCounts(r, booked, fresh, now)) return 'MOVED'
  return st
}

/**
 * B2 item 6 - "8:15 pm today", "8:15 pm tomorrow", else "8:15 pm, 31 Jan"
 * (India time; the day is counted from `now` in India time).
 */
export function answerByText(expiresAt: Date | string | number, now: Date): string {
  const dayOf = (t: number) => Math.floor((t + IST_OFFSET_MS) / (24 * HOUR_MS))
  const e = new Date(expiresAt).getTime()
  const diff = dayOf(e) - dayOf(now.getTime())
  const time = formatAmPm(e)
  if (diff === 0) return `${time} today`
  if (diff === 1) return `${time} tomorrow`
  const d = new Date(e + IST_OFFSET_MS)
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${time}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

/** B2 item 1 - the push to the artist when a booking makes other open applications overlap. */
export function bookedOverlapPush(bookedTitle: string, otherTitles: string[]): { title: string; body: string; url: string } {
  const list = otherTitles.map((t) => `"${t}"`)
  const others = list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
  return {
    title: 'Say when you are free',
    body: `You are booked for "${bookedTitle}". You also applied for ${others} at the same time: say when you are free.`,
    url: '/dashboard/artist/events',
  }
}

export type OverlapReasonKey =
  | 'overlapWaitingOther'
  | 'overlapOtherNo'
  | 'overlapOtherNoAnswer'
  | 'overlapOtherYes'
  | 'overlapYouApproved'
  | 'overlapYouDeclined'
  | 'overlapMoved'
  | 'overlapNeedsTimesRow'

/**
 * B2 item 5 - the dictionary key of the line under an overlap applicant on
 * the new show's page. Same organiser for both shows: never an "other
 * organiser" line (waiting or expired: their one confirm is the yes).
 */
export function overlapReasonKey(o: { status: string; sameOrganiser: boolean }): OverlapReasonKey | null {
  if (o.status === 'NEEDS_TIMES') return 'overlapNeedsTimesRow'
  if (o.status === 'MOVED') return 'overlapMoved'
  if (o.sameOrganiser) {
    if (o.status === 'APPROVED') return 'overlapYouApproved'
    if (o.status === 'DECLINED') return 'overlapYouDeclined'
    return null
  }
  if (o.status === 'PENDING') return 'overlapWaitingOther'
  if (o.status === 'DECLINED') return 'overlapOtherNo'
  if (o.status === 'EXPIRED') return 'overlapOtherNoAnswer'
  if (o.status === 'APPROVED') return 'overlapOtherYes'
  return null
}

/** Whether the line blocks Approve on the new show's page. */
export function isOverlapBlocking(o: { status: string; sameOrganiser: boolean }): boolean {
  if (o.status === 'APPROVED') return false
  if (o.sameOrganiser && (o.status === 'PENDING' || o.status === 'EXPIRED')) return false
  return overlapReasonKey(o) !== null
}

/**
 * B2 items 1 and 3 - the one button on the artist's card of an open
 * application: "Give your times" (booked elsewhere since, or a show
 * moved), "Ask again with different times" (after a no), or "Change
 * times" (while waiting or after a yes: the other organiser is asked
 * again). All open the same two-times step. Null when nothing applies.
 */
export function artistOverlapAction(statuses: string[]): 'give' | 'askAgain' | 'change' | null {
  if (statuses.some((s) => s === 'NEEDS_TIMES' || s === 'MOVED')) return 'give'
  if (statuses.some((s) => s === 'DECLINED' || s === 'EXPIRED')) return 'askAgain'
  if (statuses.some((s) => s === 'PENDING' || s === 'APPROVED')) return 'change'
  return null
}
