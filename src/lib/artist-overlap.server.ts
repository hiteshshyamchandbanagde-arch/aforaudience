// Batch 4 part B item 2 (25 Dec 2026) - DB side of the overlap gate. Every
// place that creates a Performance calls checkArtistOverlap before writing
// anything, then assertNoArtistOverlap inside its transaction: a per-artist
// advisory lock, then the same check again, so two approvals at the same
// moment cannot both pass. Pure rules: src/lib/artist-overlap.ts.
import type { Prisma } from '@prisma/client'
import {
  approvalStillCounts,
  effectiveOverlapStatus,
  overlapArea,
  overlapTimelineView,
  type TimelineView,
  ARTIST_OVERLAP,
  canAskAgain,
  latestRequestFor,
  overlapExpiresAt,
  parseOverlapTimes,
  resolveOverlapTimes,
  TIMES_ERROR_TEXT,
  blockingPerformances,
  NON_BLOCKING_EVENT_STATUSES,
  overlapGate,
  type GateResult,
  OPEN_APPLICATION_STATUSES,
  overlapGaps,
  showWindow,
  bookedOverlapPush,
  type OverlapGapStatus,
} from '@/lib/artist-overlap'
import { windowsOverlap } from '@/lib/venue-slot'

const DAY_MS = 24 * 60 * 60 * 1000

type OverlapDb = {
  event: { findUnique: (args: any) => Promise<any> }
  performance: { findMany: (args: any) => Promise<any[]> }
  artistOverlapRequest: { findMany: (args: any) => Promise<any[]> }
}

export const OVERLAP_EVENT_SELECT = {
  id: true,
  title: true,
  date: true,
  startTime: true,
  endTime: true,
  status: true,
  organiserId: true,
  organiser: { select: { userId: true } },
  venue: { select: { address: true, city: true, state: true } },
} as const satisfies Prisma.EventSelect

/** The artist's blocking performances for an event (DB pre-filter by date, exact test in the pure rule). */
export async function findBlockingPerformances(db: Pick<OverlapDb, 'event' | 'performance'>, artistId: string, eventId: string) {
  const event = await db.event.findUnique({ where: { id: eventId }, select: OVERLAP_EVENT_SELECT })
  if (!event) return { event: null, blocking: [] as any[] }
  const d = new Date(event.date).getTime()
  const perfs = await db.performance.findMany({
    where: {
      artistId,
      cancelledAt: null,
      eventId: { not: eventId },
      event: {
        status: { notIn: [...NON_BLOCKING_EVENT_STATUSES] },
        date: { gte: new Date(d - 2 * DAY_MS), lte: new Date(d + 2 * DAY_MS) },
      },
    },
    select: { id: true, cancelledAt: true, eventId: true, event: { select: OVERLAP_EVENT_SELECT } },
  })
  return { event, blocking: blockingPerformances(event, perfs) }
}

/** The gate, read only. Safe before any write. */
export async function checkArtistOverlap(db: OverlapDb, artistId: string, eventId: string, now: Date): Promise<GateResult> {
  const { event, blocking } = await findBlockingPerformances(db, artistId, eventId)
  if (!event || blocking.length === 0) return { ok: true }
  const requests = await db.artistOverlapRequest.findMany({
    where: { artistId, newEventId: eventId },
    select: { id: true, blockingPerformanceId: true, status: true, expiresAt: true, leaveAt: true, arriveAt: true, createdAt: true },
  })
  return overlapGate(event, blocking, requests, now)
}

export class ArtistOverlapError extends Error {
  code = ARTIST_OVERLAP
  constructor(public missing: string[]) {
    super(ARTIST_OVERLAP)
  }
}

export function isArtistOverlapError(err: unknown): err is ArtistOverlapError {
  return err instanceof ArtistOverlapError
}

/** One lock per artist for the rest of the transaction. */
export async function lockArtistOverlap(tx: { $executeRaw: (...args: any[]) => Promise<unknown> }, artistId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`artist-overlap:${artistId}`}))`
}

/** Inside the transaction that creates the Performance: lock, check again, throw on an overlap. */
export async function assertNoArtistOverlap(
  tx: OverlapDb & { $executeRaw: (...args: any[]) => Promise<unknown> },
  artistId: string,
  eventId: string,
  now: Date
): Promise<void> {
  await lockArtistOverlap(tx, artistId)
  const gate = await checkArtistOverlap(tx, artistId, eventId, now)
  if (!gate.ok) throw new ArtistOverlapError(gate.missing)
}

/** The 409 body every creation path answers with. */
export function overlapConflictBody(message: string) {
  return { error: message, code: ARTIST_OVERLAP }
}

export type OverlapTx = Prisma.TransactionClient

export type OverlapAsk = { performanceId: string; blockingEventId: string; leaveAt: Date; arriveAt: Date; expiresAt: Date; perf: any }

/**
 * The apply step's server side. Returns null when nothing blocks (or every
 * blocking show already has a yes that still counts). Otherwise either the
 * 409 body that opens the artist's two-times step (no times sent yet, with
 * the artist's OWN shows: name and time), a 400 for times that don't fit,
 * a 409 for asking again after a no with the same times, or the requests to
 * create. Reads only.
 */
export async function planOverlapAsk(
  db: OverlapDb,
  artistId: string,
  eventId: string,
  rawTimes: unknown,
  now: Date,
  opts: { force?: boolean } = {}
): Promise<null | { status: number; body: Record<string, unknown> } | { asks: OverlapAsk[] }> {
  const { event, blocking } = await findBlockingPerformances(db, artistId, eventId)
  if (!event || blocking.length === 0) return null
  // force (asking again with new times): every blocking show is asked again.
  const gate = opts.force ? { ok: false as const, missing: blocking.map((p: any) => p.id) } : await checkArtistOverlap(db, artistId, eventId, now)
  if (gate.ok) return null
  const missing = blocking.filter((p: any) => gate.missing.includes(p.id))
  const times = parseOverlapTimes(rawTimes)
  const show = (e: any) => ({ title: e.title, date: e.date, startTime: e.startTime, endTime: e.endTime })
  if (missing.some((p: any) => !times[p.id])) {
    return {
      status: 409,
      body: {
        error: 'You already have a show at this time',
        code: 'ARTIST_OVERLAP_TIMES',
        newShow: show(event),
        shows: missing.map((p: any) => ({ performanceId: p.id, ...show(p.event) })),
      },
    }
  }
  const requests = await db.artistOverlapRequest.findMany({
    where: { artistId, newEventId: eventId },
    select: { id: true, blockingPerformanceId: true, status: true, expiresAt: true, leaveAt: true, arriveAt: true, createdAt: true },
  })
  const asks: OverlapAsk[] = []
  for (const p of missing) {
    const r = resolveOverlapTimes(p.event, event, times[p.id])
    if ('error' in r) return { status: 400, body: { error: TIMES_ERROR_TEXT[r.error], code: 'OVERLAP_TIMES_INVALID', performanceId: p.id } }
    if (!canAskAgain(latestRequestFor(p.id, requests), r.leaveAt, r.arriveAt, now)) {
      return { status: 409, body: { error: 'The organiser said no to these times. You can ask again with different times.', code: 'OVERLAP_SAME_TIMES', performanceId: p.id } }
    }
    asks.push({ performanceId: p.id, blockingEventId: p.event.id, leaveAt: r.leaveAt, arriveAt: r.arriveAt, expiresAt: overlapExpiresAt(now, p.event, event), perf: p })
  }
  return { asks }
}

/** Writes the requests (an open one for the same pair is withdrawn first: one PENDING per pair). */
export async function createOverlapRequests(
  tx: { artistOverlapRequest: { updateMany: (a: any) => Promise<unknown>; create: (a: any) => Promise<any> } },
  artistId: string,
  newEventId: string,
  asks: OverlapAsk[]
) {
  const rows = []
  for (const a of asks) {
    await tx.artistOverlapRequest.updateMany({
      where: { artistId, newEventId, blockingPerformanceId: a.performanceId, status: 'PENDING' },
      data: { status: 'WITHDRAWN' },
    })
    rows.push(
      await tx.artistOverlapRequest.create({
        data: {
          artistId,
          newEventId,
          blockingEventId: a.blockingEventId,
          blockingPerformanceId: a.performanceId,
          leaveAt: a.leaveAt,
          arriveAt: a.arriveAt,
          expiresAt: a.expiresAt,
          status: 'PENDING',
        },
      })
    )
  }
  return rows
}

type DecideDb = {
  artistOverlapRequest: { findUnique: (a: any) => Promise<any>; updateMany: (a: any) => Promise<{ count: number }> }
}

type Push = { userId: string; push: { title: string; body: string; url: string } }

/**
 * A's answer. Only the blocking show's organiser or an admin; PENDING and
 * before expiresAt only (guarded write, so a late or second answer is 409).
 * Tells the artist and the new show's organiser; neither push names the
 * other organiser's show.
 */
export async function decideOverlapRequest(
  db: DecideDb,
  id: string,
  user: { id: string; role: string },
  decision: 'APPROVE' | 'DECLINE',
  now: Date
): Promise<{ ok: true; status: 'APPROVED' | 'DECLINED'; pushes: Push[] } | { ok: false; status: number; error: string }> {
  const r = await db.artistOverlapRequest.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      blockingEvent: { select: { organiserId: true, organiser: { select: { userId: true } } } },
      newEvent: { select: { id: true, title: true, organiserId: true, organiser: { select: { userId: true } } } },
      artist: { select: { userId: true, user: { select: { displayName: true, name: true } } } },
    },
  })
  if (!r) return { ok: false, status: 404, error: 'Request not found' }
  if (user.role !== 'ADMIN' && r.blockingEvent.organiser.userId !== user.id) {
    return { ok: false, status: 403, error: 'Only the organiser of that show can answer.' }
  }
  const status = decision === 'APPROVE' ? 'APPROVED' : 'DECLINED'
  const res = await db.artistOverlapRequest.updateMany({
    where: { id, status: 'PENDING', expiresAt: { gt: now } },
    data: { status, decidedAt: now, decidedByUserId: user.id },
  })
  if (res.count === 0) {
    const late = r.status === 'PENDING' && new Date(r.expiresAt).getTime() <= now.getTime()
    return { ok: false, status: 409, error: late ? 'The time to answer has passed.' : 'This request was already answered.' }
  }
  const artistName = r.artist.user?.displayName || r.artist.user?.name || 'The artist'
  const yes = status === 'APPROVED'
  // B2 item 5 - same organiser for both shows: no "other organiser" push to themselves.
  const same = !!r.newEvent.organiserId && r.newEvent.organiserId === r.blockingEvent.organiserId
  return {
    ok: true,
    status,
    pushes: [
      {
        userId: r.artist.userId,
        push: {
          title: yes ? 'The other organiser said yes' : 'The other organiser said no',
          body: yes
            ? `Your times for "${r.newEvent.title}" were approved. The organiser of "${r.newEvent.title}" decides next.`
            : `Your times for "${r.newEvent.title}" were not approved. You can ask again with different times.`,
          url: '/dashboard/artist/events',
        },
      },
      {
        userId: r.newEvent.organiser.userId,
        push: {
          title: yes ? 'Other organiser said yes' : 'Other organiser said no',
          body: yes
            ? `${artistName}'s other show approved the times. You can now decide on "${r.newEvent.title}".`
            : `${artistName}'s other show did not approve the times, so ${artistName} can't be confirmed for "${r.newEvent.title}".`,
          url: `/dashboard/organiser/events/${r.newEvent.id}`,
        },
      },
    ].filter((p) => !same || p.userId !== r.newEvent.organiser.userId),
  }
}

/**
 * Same organiser for both shows: their one confirm on the new show also
 * stores their yes (APPROVED) on the requests whose blocking show is theirs.
 */
export async function approveOwnOverlapRequests(
  db: { artistOverlapRequest: { updateMany: (a: any) => Promise<{ count: number }> } },
  organiserId: string,
  artistId: string,
  newEventId: string,
  userId: string,
  now: Date
): Promise<number> {
  const res = await db.artistOverlapRequest.updateMany({
    // B2 item 5 - also after expiresAt: nobody else had to answer, so the
    // organiser's own confirm is the yes even when the 24 h have passed.
    where: { artistId, newEventId, status: 'PENDING', blockingEvent: { organiserId } },
    data: { status: 'APPROVED', decidedAt: now, decidedByUserId: userId },
  })
  return res.count
}

/**
 * Batch 4 B item 7 - the blocking show is cancelled or the artist left it:
 * the block is gone (the gate reads live rows) and an open request closes
 * (WITHDRAWN). Also used when the new show is cancelled.
 */
export async function closeOpenOverlapRequests(
  db: { artistOverlapRequest: { updateMany: (a: any) => Promise<{ count: number }> } },
  by: { blockingPerformanceId: string } | { eventId: string },
  now: Date
): Promise<number> {
  const where = 'eventId' in by
    ? { status: 'PENDING', OR: [{ blockingEventId: by.eventId }, { newEventId: by.eventId }] }
    : { status: 'PENDING', blockingPerformanceId: by.blockingPerformanceId }
  const res = await db.artistOverlapRequest.updateMany({ where, data: { status: 'WITHDRAWN', decidedAt: now } })
  return res.count
}

/**
 * Batch 4 B item 6 - the cron's "no answer" pass: a PENDING request past
 * expiresAt gets one push to the artist and to the new show's organiser.
 * noAnswerPushAt is claimed with a guarded write, so it goes out once even
 * when two runs overlap. Reads already treat the row as expired.
 */
export async function overlapNoAnswerPass(
  db: {
    artistOverlapRequest: { findMany: (a: any) => Promise<any[]>; updateMany: (a: any) => Promise<{ count: number }> }
  },
  send: (userId: string, push: { title: string; body: string; url: string }) => Promise<unknown>,
  now: Date,
  take: number
): Promise<number> {
  const due = await db.artistOverlapRequest.findMany({
    where: { status: 'PENDING', expiresAt: { lte: now }, noAnswerPushAt: null },
    orderBy: { expiresAt: 'asc' },
    take,
    select: {
      id: true,
      newEvent: { select: { id: true, title: true, organiserId: true, organiser: { select: { userId: true } } } },
      blockingEvent: { select: { organiserId: true } },
      artist: { select: { userId: true } },
    },
  })
  let sent = 0
  for (const r of due) {
    const claim = await db.artistOverlapRequest.updateMany({ where: { id: r.id, noAnswerPushAt: null }, data: { noAnswerPushAt: now } })
    if (claim.count === 0) continue
    // B2 item 5 - same organiser for both shows: their own confirm still
    // works after the limit, so there is no "other organiser" to wait for.
    if (r.newEvent.organiserId && r.newEvent.organiserId === r.blockingEvent?.organiserId) continue
    const push = overlapNoAnswerPushFor(r.newEvent.title)
    await send(r.artist.userId, { ...push, url: '/dashboard/artist/events' }).catch(() => null)
    await send(r.newEvent.organiser.userId, { ...push, url: `/dashboard/organiser/events/${r.newEvent.id}` }).catch(() => null)
    sent++
  }
  return sent
}

function overlapNoAnswerPushFor(newTitle: string) {
  return {
    title: 'No answer from the other organiser',
    body: `No answer in time means no, so the artist can't be confirmed for "${newTitle}".`,
  }
}

export const OVERLAP_VIEW_SELECT = {
  id: true,
  artistId: true,
  blockingPerformanceId: true,
  status: true,
  expiresAt: true,
  leaveAt: true,
  arriveAt: true,
  createdAt: true,
  newEvent: { select: { id: true, title: true, date: true, startTime: true, endTime: true, organiserId: true, venue: { select: { address: true, city: true, state: true } } } },
  blockingEvent: { select: { id: true, title: true, date: true, startTime: true, endTime: true, organiserId: true, venue: { select: { address: true, city: true, state: true } } } },
  artist: { select: { user: { select: { displayName: true, name: true } } } },
} as const satisfies Prisma.ArtistOverlapRequestSelect

export type OverlapViewRow = {
  id: string
  artistId: string
  blockingPerformanceId: string
  status: string
  expiresAt: Date
  leaveAt: Date
  arriveAt: Date
  createdAt: Date
  newEvent: { id: string; title: string; date: Date; startTime: string; endTime: string; organiserId?: string; venue: { address: string; city: string; state?: string | null } | null }
  blockingEvent: { id: string; title: string; date: Date; startTime: string; endTime: string; organiserId?: string; venue: { address: string; city: string; state?: string | null } | null }
  artist: { user: { displayName?: string | null; name?: string | null } | null }
}

export type OverlapViewItem = {
  requestId: string | null
  artistId: string
  artistName: string
  status: string
  expiresAt: string
  /** Both shows are this organiser's: one confirm on the new show is their yes. */
  sameOrganiser: boolean
  timeline: TimelineView
}

/**
 * What one organiser may see of the overlap requests on their show.
 * side 'new' (B, the show the artist applied to): the latest request per
 * artist and blocking show; side 'booked' (A): the requests that ask A.
 * Never the other show's title, id or organiser: only its time and area
 * (overlapTimelineView), and the request id only to A, who answers it.
 */
export function overlapViewFor(rows: OverlapViewRow[], side: 'new' | 'booked', now: Date): OverlapViewItem[] {
  const latest = new Map<string, OverlapViewRow>()
  for (const r of rows) {
    const k = `${r.artistId}:${r.blockingPerformanceId}`
    const cur = latest.get(k)
    if (!cur || new Date(r.createdAt).getTime() > new Date(cur.createdAt).getTime()) latest.set(k, r)
  }
  const out: OverlapViewItem[] = []
  for (const r of latest.values()) {
    const booked = { ...r.blockingEvent, area: overlapArea(r.blockingEvent.venue), mine: side === 'booked' }
    const fresh = { ...r.newEvent, area: overlapArea(r.newEvent.venue), mine: side === 'new' }
    let status: string = effectiveOverlapStatus(r, now)
    if (status === 'APPROVED' && !approvalStillCounts(r, booked, fresh, now)) status = 'MOVED'
    if (status === 'WITHDRAWN') continue
    out.push({
      requestId: side === 'booked' ? r.id : null,
      artistId: r.artistId,
      artistName: r.artist.user?.displayName || r.artist.user?.name || '',
      status,
      expiresAt: new Date(r.expiresAt).toISOString(),
      sameOrganiser: !!r.newEvent.organiserId && r.newEvent.organiserId === r.blockingEvent.organiserId,
      timeline: overlapTimelineView(
        { ...booked, mine: booked.mine || (side === 'new' && !!r.newEvent.organiserId && r.newEvent.organiserId === r.blockingEvent.organiserId) },
        { ...fresh, mine: fresh.mine || (side === 'booked' && !!r.newEvent.organiserId && r.newEvent.organiserId === r.blockingEvent.organiserId) },
        r.leaveAt,
        r.arriveAt
      ),
    })
  }
  return out.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
}


// ---- Batch 4 B2 (25 Dec 2026) ----

const GAP_REQUEST_SELECT = { id: true, blockingPerformanceId: true, status: true, expiresAt: true, leaveAt: true, arriveAt: true, createdAt: true } as const satisfies Prisma.ArtistOverlapRequestSelect

type GapDb = OverlapDb & { application: { findMany: (args: any) => Promise<any[]> } }

export type OverlapGap = { eventId: string; artistId: string; status: OverlapGapStatus; booked: any; fresh: any }

/** B2 item 1 - the gaps (NEEDS_TIMES / MOVED) of one open application. */
export async function overlapGapsForApplication(db: OverlapDb, artistId: string, eventId: string, applicationStatus: string, now: Date): Promise<OverlapGap[]> {
  if (!(OPEN_APPLICATION_STATUSES as readonly string[]).includes(applicationStatus)) return []
  const { event, blocking } = await findBlockingPerformances(db, artistId, eventId)
  if (!event || blocking.length === 0) return []
  const requests = await db.artistOverlapRequest.findMany({ where: { artistId, newEventId: eventId }, select: GAP_REQUEST_SELECT })
  return overlapGaps(applicationStatus, event, blocking, requests, now).map((g) => ({ eventId, artistId, status: g.status, booked: g.perf.event, fresh: event }))
}

/** B2 item 1 - the artist's own open applications that need (new) times: both shows are theirs. */
export async function artistOverlapGaps(db: GapDb, artistId: string, now: Date): Promise<Record<string, Array<{ status: OverlapGapStatus; show: string }>>> {
  const apps = await db.application.findMany({
    where: { artistId, status: { in: [...OPEN_APPLICATION_STATUSES] }, event: { status: { notIn: [...NON_BLOCKING_EVENT_STATUSES] } } },
    select: { eventId: true, status: true },
    take: 50,
  })
  const out: Record<string, Array<{ status: OverlapGapStatus; show: string }>> = {}
  for (const a of apps) {
    for (const g of await overlapGapsForApplication(db, artistId, a.eventId, a.status, now)) {
      ;(out[a.eventId] ||= []).push({ status: g.status, show: g.booked.title })
    }
  }
  return out
}

export type OverlapNeedsTimesItem = {
  requestId: null
  artistId: string
  artistName: string
  status: 'NEEDS_TIMES'
  expiresAt: string
  sameOrganiser: boolean
  timeline: null
  /** The other show: only its time and area, never its title, id or organiser. */
  otherShow: { start: string; end: string; area: string }
}

/**
 * B2 item 1 - B's list: open applicants booked elsewhere since applying,
 * with no request yet (MOVED ones already come from overlapViewFor).
 */
export async function eventOverlapNeedsTimes(db: GapDb, eventId: string, now: Date): Promise<OverlapNeedsTimesItem[]> {
  const apps = await db.application.findMany({
    where: { eventId, status: { in: [...OPEN_APPLICATION_STATUSES] } },
    select: { artistId: true, status: true, artist: { select: { user: { select: { displayName: true, name: true } } } } } satisfies Prisma.ApplicationSelect,
    take: 200,
  })
  const out: OverlapNeedsTimesItem[] = []
  for (const a of apps) {
    for (const g of await overlapGapsForApplication(db, a.artistId, eventId, a.status, now)) {
      if (g.status !== 'NEEDS_TIMES') continue
      const w = showWindow(g.booked)
      out.push({
        requestId: null,
        artistId: a.artistId,
        artistName: a.artist?.user?.displayName || a.artist?.user?.name || '',
        status: 'NEEDS_TIMES',
        expiresAt: '',
        sameOrganiser: !!g.fresh.organiserId && g.fresh.organiserId === g.booked.organiserId,
        timeline: null,
        otherShow: { start: new Date(w.start).toISOString(), end: new Date(w.end).toISOString(), area: overlapArea(g.booked.venue) },
      })
    }
  }
  return out
}

/**
 * B2 item 1 - after a booking on `bookedEventId`: the artist's other open
 * applications whose shows now overlap it. One push (all titles), or null.
 */
export async function bookedOverlapPushFor(
  db: { event: { findUnique: (a: any) => Promise<any> }; application: { findMany: (a: any) => Promise<any[]> } },
  artistId: string,
  bookedEventId: string
): Promise<{ title: string; body: string; url: string } | null> {
  const booked = await db.event.findUnique({ where: { id: bookedEventId }, select: { id: true, title: true, date: true, startTime: true, endTime: true } })
  if (!booked) return null
  const d = new Date(booked.date).getTime()
  const apps = await db.application.findMany({
    where: {
      artistId,
      eventId: { not: bookedEventId },
      status: { in: [...OPEN_APPLICATION_STATUSES] },
      event: { status: { notIn: [...NON_BLOCKING_EVENT_STATUSES] }, date: { gte: new Date(d - 2 * DAY_MS), lte: new Date(d + 2 * DAY_MS) } },
    },
    select: { event: { select: { id: true, title: true, date: true, startTime: true, endTime: true, status: true } } },
  })
  const w = showWindow(booked)
  const titles = apps
    .map((a) => a.event)
    .filter((e) => e && e.id !== bookedEventId && !(NON_BLOCKING_EVENT_STATUSES as readonly string[]).includes(String(e.status ?? '')) && windowsOverlap(w, showWindow(e)))
    .map((e) => e.title)
  return titles.length ? bookedOverlapPush(booked.title, titles) : null
}

/**
 * Sends bookedOverlapPushFor's push after the response. Never throws: a
 * failing lookup or push never breaks the booking.
 */
export function notifyBookedOverlap(
  db: Parameters<typeof bookedOverlapPushFor>[0],
  send: (userId: string, push: { title: string; body: string; url: string }) => Promise<unknown>,
  after: (fn: () => Promise<void>, label: string) => void,
  artistUserId: string,
  artistId: string,
  bookedEventId: string
): void {
  try {
    after(async () => {
      try {
        const push = await bookedOverlapPushFor(db, artistId, bookedEventId)
        if (push) await send(artistUserId, push)
      } catch (err) {
        console.error('[overlap booked push] skipped:', err)
      }
    }, 'overlap-booked')
  } catch (err) {
    console.error('[overlap booked push] skipped:', err)
  }
}

/**
 * B2 item 4 - the new show's organiser rejects the application: its open
 * requests close (WITHDRAWN) so the other organiser is not asked for
 * nothing and no "no answer" push goes out. Runs in the rejection's write.
 */
export function closeRequestsForApplication(
  db: { artistOverlapRequest: { updateMany: (a: any) => any } },
  artistId: string,
  newEventId: string,
  now: Date
) {
  return db.artistOverlapRequest.updateMany({ where: { artistId, newEventId, status: 'PENDING' }, data: { status: 'WITHDRAWN', decidedAt: now } })
}
