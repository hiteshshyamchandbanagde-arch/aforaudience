// Batch 4 part B item 2 (25 Dec 2026) - DB side of the overlap gate. Every
// place that creates a Performance calls checkArtistOverlap before writing
// anything, then assertNoArtistOverlap inside its transaction: a per-artist
// advisory lock, then the same check again, so two approvals at the same
// moment cannot both pass. Pure rules: src/lib/artist-overlap.ts.
import type { Prisma } from '@prisma/client'
import {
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
} from '@/lib/artist-overlap'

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
} as const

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
  now: Date
): Promise<null | { status: number; body: Record<string, unknown> } | { asks: OverlapAsk[] }> {
  const { event, blocking } = await findBlockingPerformances(db, artistId, eventId)
  if (!event || blocking.length === 0) return null
  const gate = await checkArtistOverlap(db, artistId, eventId, now)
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
