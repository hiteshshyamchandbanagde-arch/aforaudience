// Batch 3 item 2 (Hitesh, 23 Dec 2026) - pay at the door: writes down the
// release of unpaid seats (src/lib/door-release.ts has the rule) and tells
// the holder and every accepted guest once.
//
// Called from:
//   - the 15-minute cron (doorReleasePass): writes every due booking down
//     and pushes;
//   - POST /api/bookings (releaseDueForEvent inside its transaction): frees
//     the seats at the moment somebody books, so the rule holds without the
//     cron. The caller pushes after the response (notifyDoorReleased).
// The write is guarded on doorReleasedAt null / entryPaidAt null /
// checkedInAt null, so the cron and a booking racing each other release a
// booking once, and only the one that wrote it sends the push.
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { isDoorReleaseDue, doorReleaseAt, istClock } from '@/lib/door-release'

const DAY_MS = 24 * 60 * 60 * 1000

const CANDIDATE_SELECT = {
  id: true,
  status: true,
  paymentMethod: true,
  totalAmount: true,
  entryPaidAt: true,
  checkedInAt: true,
  doorReleasedAt: true,
  createdAt: true,
  companionTags: { where: { status: 'ACCEPTED' }, select: { checkedInAt: true } },
  event: { select: { id: true, date: true, startTime: true, doorReleaseExtraMin: true } },
} as const

type Candidate = {
  id: string
  status: string
  paymentMethod: string
  totalAmount: number
  entryPaidAt: Date | null
  checkedInAt: Date | null
  doorReleasedAt: Date | null
  createdAt: Date
  companionTags: { checkedInAt: Date | null }[]
  event: { id: string; date: Date; startTime: string; doorReleaseExtraMin: number }
}

const candidateWhere = {
  status: 'CONFIRMED' as const,
  paymentMethod: 'AT_ENTRY' as const,
  totalAmount: { gt: 0 },
  entryPaidAt: null,
  checkedInAt: null,
  doorReleasedAt: null,
}

// A release more than this late is not written by the cron (the show is
// long over; the 24 h auto no-show pass handles it, and no stale push).
const STALE_MS = 6 * 60 * 60 * 1000

function dueIds(rows: Candidate[], now: Date, skipStale = false): string[] {
  return rows
    .filter((b) => isDoorReleaseDue(b, b.event, now, b.companionTags.filter((t) => !!t.checkedInAt).length))
    .filter((b) => !skipStale || now.getTime() - doorReleaseAt(b.event, b.createdAt).getTime() <= STALE_MS)
    .map((b) => b.id)
}

/** Writes the release; returns the ids this call actually released. */
async function writeRelease(client: any, ids: string[], now: Date): Promise<string[]> {
  if (ids.length === 0) return []
  const released: string[] = []
  for (const id of ids) {
    // Guarded per row: a guest scanned in meanwhile keeps the booking.
    const res = await client.booking.updateMany({
      where: { id, ...candidateWhere, companionTags: { none: { status: 'ACCEPTED', checkedInAt: { not: null } } } },
      data: { attendance: 'NO_SHOW', doorReleasedAt: now },
    })
    if (res.count > 0) released.push(id)
  }
  return released
}

/**
 * Inside the booking transaction: lock the event row (so a late arrival
 * re-claiming seats and a new booking are decided one after the other) and
 * release every due pay-at-door booking of this event. Returns the released
 * ids; the caller pushes after the response with notifyDoorReleased.
 */
export async function releaseDueForEvent(tx: any, eventId: string, now: Date = new Date()): Promise<string[]> {
  await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`
  const rows = (await tx.booking.findMany({ where: { eventId, ...candidateWhere }, select: CANDIDATE_SELECT, take: 500 })) as Candidate[]
  return writeRelease(tx, dueIds(rows, now), now)
}

/** Push text for a released booking (holder and guests). */
export function doorReleasedPush(title: string, releasedAtLabel: string, eventId: string) {
  return {
    title: 'Your seats were released',
    body: `${title}: nobody paid at the door by ${releasedAtLabel}, so your seats went back on sale. If you are on the way, the door can still let you in after payment while seats are left.`,
    url: `/events/${eventId}`,
  }
}

/** One push per holder and per accepted guest of each released booking. */
export async function sendDoorReleasedPushes(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0
  const rows = await prisma.booking.findMany({
    where: { id: { in: ids } },
    select: {
      userId: true,
      createdAt: true,
      companionTags: { where: { status: 'ACCEPTED' }, select: { taggedUserId: true } },
      event: { select: { id: true, title: true, date: true, startTime: true, doorReleaseExtraMin: true } },
    },
  })
  let sent = 0
  for (const b of rows) {
    const label = istClock(doorReleaseAt(b.event, b.createdAt))
    const payload = doorReleasedPush(b.event.title, label, b.event.id)
    const people = new Set([b.userId, ...b.companionTags.map((t: { taggedUserId: string }) => t.taggedUserId)])
    for (const userId of people) {
      try {
        await sendPushToUser(userId, payload)
        sent++
      } catch (err) {
        console.error('[door-release] push failed', err)
      }
    }
  }
  return sent
}

/** After the booking response: push for the bookings the booking API released. */
export function notifyDoorReleased(ids: string[]): void {
  if (ids.length === 0) return
  notifyAfterResponse(() => sendDoorReleasedPushes(ids).then(() => undefined), 'door-release')
}

/** Cron pass: writes down every due release (capped) and pushes once. */
export async function doorReleasePass(now: Date = new Date(), take = 200): Promise<{ released: number; pushes: number }> {
  // Releases fall between (start - 30 min) and start + 15; the event date is
  // the India day, so a +-1 day bound is enough and the exact check is in code.
  const rows = (await prisma.booking.findMany({
    where: { ...candidateWhere, event: { date: { gte: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + DAY_MS) } } },
    select: CANDIDATE_SELECT,
    // Earliest shows first, so tomorrow's bookings never crowd out today's.
    orderBy: [{ event: { date: 'asc' } }, { createdAt: 'asc' }],
    take,
  })) as Candidate[]
  const released = await writeRelease(prisma, dueIds(rows, now, true), now)
  const pushes = await sendDoorReleasedPushes(released)
  return { released: released.length, pushes }
}
