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
import { isDoorReleaseDue, doorReleaseAt, istClock, readmitFit, releasedDoorMessage, DOOR_RELEASED_FULL, inDoorReminderWindow, isDoorReleaseCandidate } from '@/lib/door-release'
import { OCCUPANCY_BOOKING_SELECT, bookingSections, holdingBookingWhere, seatsHeldBySection, toOccupancyBooking } from '@/lib/event-occupancy'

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

/** Who sends the release pushes; the self-test swaps in fakes. */
export type DoorReleaseDeps = { client: any; send: (userId: string, payload: ReturnType<typeof doorReleasedPush>) => Promise<unknown> }
const defaultDeps = (): DoorReleaseDeps => ({ client: prisma, send: sendPushToUser })

/** Per released booking, people not to push (somebody standing at the door). */
export type DoorReleaseSkip = Record<string, string[]>

/**
 * One push per holder and per accepted guest of each released booking,
 * minus the people in skip (bookingId -> userIds).
 */
export async function sendDoorReleasedPushes(ids: string[], skip: DoorReleaseSkip = {}, deps: DoorReleaseDeps = defaultDeps()): Promise<number> {
  if (ids.length === 0) return 0
  const rows = await deps.client.booking.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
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
    const people = new Set<string>([b.userId, ...b.companionTags.map((t: { taggedUserId: string }) => t.taggedUserId)])
    for (const userId of skip[b.id] ?? []) people.delete(userId)
    for (const userId of people) {
      try {
        await deps.send(userId, payload)
        sent++
      } catch (err) {
        console.error('[door-release] push failed', err)
      }
    }
  }
  return sent
}

/** After the response: push for the bookings this request released. */
export function notifyDoorReleased(ids: string[], skip: DoorReleaseSkip = {}): void {
  if (ids.length === 0) return
  notifyAfterResponse(() => sendDoorReleasedPushes(ids, skip).then(() => undefined), 'door-release')
}

/**
 * Batch 3 part C (24 Dec 2026) - a door scan releases every due booking of
 * the show, so it must push like the cron would. The scanned booking is
 * left out where its people are at the door: the scanned person always;
 * when the booking is re-admitted in this request, the whole booking.
 */
export function doorReleaseNotice(step: DoorReleaseStep, scanned: { bookingId: string; userId: string }): { ids: string[]; skip: DoorReleaseSkip } {
  if (step.kind === 'readmitted') return { ids: step.releasedIds.filter((id) => id !== scanned.bookingId), skip: {} }
  return { ids: step.releasedIds, skip: { [scanned.bookingId]: [scanned.userId] } }
}

/** Cron pass: writes down every due release (capped) and pushes once. */
export async function doorReleasePass(now: Date = new Date(), take = 200, deps: DoorReleaseDeps = defaultDeps()): Promise<{ released: number; pushes: number }> {
  // Releases fall between (start - 30 min) and start + 15; the event date is
  // the India day, so a +-1 day bound is enough and the exact check is in code.
  const rows = (await deps.client.booking.findMany({
    where: { ...candidateWhere, event: { date: { gte: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + DAY_MS) } } },
    select: CANDIDATE_SELECT,
    // Earliest shows first, so tomorrow's bookings never crowd out today's.
    orderBy: [{ event: { date: 'asc' } }, { createdAt: 'asc' }],
    take,
  })) as Candidate[]
  const released = await writeRelease(deps.client, dueIds(rows, now, true), now)
  const pushes = await sendDoorReleasedPushes(released, {}, deps)
  return { released: released.length, pushes }
}

// ---------------------------------------------------------------------------
// Late arrival at the door (scan of a released ticket).

// releasedIds: every booking this scan released (scanned one included);
// the route pushes them after its transaction (doorReleaseNotice).
export type DoorReleaseStep =
  | { kind: 'none'; releasedIds: string[] }
  | { kind: 'released'; releasedIds: string[]; releasedAt: Date; seatsLeft: number; canReadmit: boolean }
  | { kind: 'readmitted'; releasedIds: string[]; releasedAt: Date; seatsLeft: number }

/**
 * Under the door's event-then-booking row locks (checkin routes): writes down any due release of this event,
 * then, if this booking is released, works out whether its seats are still
 * free. With confirmPaid and enough seats it re-claims them (doorReleasedAt
 * cleared, attendance back to RESERVED) so the caller records the payment
 * and checks the person in. Never oversells: the count is taken under the
 * event lock that every booking takes too.
 */
export async function doorReleaseStep(tx: any, eventId: string, bookingId: string, confirmPaid: boolean, now: Date = new Date()): Promise<DoorReleaseStep> {
  const releasedIds = await releaseDueForEvent(tx, eventId, now)
  const b = await tx.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, status: true, seats: true, doorReleasedAt: true, entryPaidAt: true, checkedInAt: true, bookingSeats: { select: { seatId: true } }, _count: { select: { plusOnes: true } } },
  })
  if (!b || b.status !== 'CONFIRMED' || !b.doorReleasedAt || b.entryPaidAt || b.checkedInAt) return { kind: 'none', releasedIds }
  const event = await tx.event.findUnique({ where: { id: eventId }, select: { totalSeats: true, venueId: true, venue: { select: { seatingMode: true } }, ticketTiers: { select: { sectionName: true, totalSeats: true } } } })
  const { seatsLeft, canReadmit } = await freeSeatsFor(tx, eventId, b, event, now)
  if (!confirmPaid || !canReadmit) return { kind: 'released', releasedIds, releasedAt: b.doorReleasedAt, seatsLeft, canReadmit }
  const res = await tx.booking.updateMany({
    where: { id: bookingId, doorReleasedAt: { not: null }, entryPaidAt: null, checkedInAt: null },
    data: { doorReleasedAt: null, attendance: 'RESERVED' },
  })
  if (res.count === 0) return { kind: 'none', releasedIds }
  return { kind: 'readmitted', releasedIds, releasedAt: b.doorReleasedAt, seatsLeft: seatsLeft - seatsNeededOf(b) }
}

function seatsNeededOf(b: { seats: unknown; bookingSeats: { seatId: string }[]; _count: { plusOnes: number } }): number {
  if (b.bookingSeats.length > 0) return b.bookingSeats.length
  return Object.values(bookingSections({ status: 'CONFIRMED', seats: b.seats, plusOnes: b._count.plusOnes })).reduce((s, n) => s + n, 0)
}

async function freeSeatsFor(
  tx: any,
  eventId: string,
  b: { id: string; seats: unknown; bookingSeats: { seatId: string }[]; _count: { plusOnes: number } },
  event: { totalSeats: number; venueId: string | null; venue: { seatingMode: string } | null; ticketTiers: { sectionName: string; totalSeats: number }[] },
  now: Date
): Promise<{ seatsLeft: number; canReadmit: boolean }> {
  // Numbered seats: this booking's own seats must all still be free.
  if (event.venue?.seatingMode === 'NUMBERED' && event.venueId) {
    const [seatTotal, heldRows] = await Promise.all([
      tx.seat.count({ where: { venueId: event.venueId } }),
      tx.bookingSeat.findMany({ where: { booking: { eventId, id: { not: b.id }, ...holdingBookingWhere(now) } }, select: { seatId: true } }),
    ])
    return readmitFit({ mode: 'numbered', mySeatIds: b.bookingSeats.map((s) => s.seatId), heldSeatIds: heldRows.map((r: { seatId: string }) => r.seatId), seatTotal })
  }
  const rows = await tx.booking.findMany({ where: { eventId, id: { not: b.id }, ...holdingBookingWhere(now) }, select: OCCUPANCY_BOOKING_SELECT })
  const heldBySection = seatsHeldBySection(rows.map(toOccupancyBooking), now)
  const need = bookingSections({ status: 'CONFIRMED', seats: b.seats, plusOnes: b._count.plusOnes })
  if (event.ticketTiers.length > 0) return readmitFit({ mode: 'tiers', need, tiers: event.ticketTiers, heldBySection })
  return readmitFit({ mode: 'flat', need, totalSeats: event.totalSeats, heldBySection })
}

/** The 409 answer for a released booking that cannot be let in. */
export function releasedFullBody(step: { releasedAt: Date; seatsLeft: number }, attendeeName: string | null) {
  return {
    ok: false,
    reason: DOOR_RELEASED_FULL,
    released: { at: step.releasedAt, seatsLeft: step.seatsLeft },
    attendeeName,
    message: `${releasedDoorMessage(step.releasedAt, step.seatsLeft)}. Not enough seats left for this booking: do not admit.`,
  }
}

// ---------------------------------------------------------------------------
// Day-of-show reminder (cron): "Today: reach the door and pay by 6:30 pm."

export function doorReminderPush(title: string, timeLabel: string, eventId: string) {
  return {
    title: 'Pay at the door today',
    body: `${title}: reach the door and pay by ${timeLabel}. After that your seats are released.`,
    url: `/tickets`,
  }
}

/** Cron pass: one reminder per holder and guest of each unpaid pay-at-door booking in the window. */
export async function doorReminderPass(now: Date = new Date(), take = 200): Promise<number> {
  const rows = await prisma.booking.findMany({
    where: { ...candidateWhere, event: { date: { gte: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + DAY_MS) } } },
    select: {
      ...CANDIDATE_SELECT,
      userId: true,
      companionTags: { where: { status: 'ACCEPTED' }, select: { checkedInAt: true, taggedUserId: true } },
      event: { select: { id: true, title: true, date: true, startTime: true, doorReleaseExtraMin: true } },
    },
    orderBy: [{ event: { date: 'asc' } }, { createdAt: 'asc' }],
    take,
  })
  let sent = 0
  for (const b of rows as any[]) {
    const guestsIn = b.companionTags.filter((t: { checkedInAt: Date | null }) => !!t.checkedInAt).length
    if (!isDoorReleaseCandidate(b, guestsIn)) continue
    const at = doorReleaseAt(b.event, b.createdAt)
    if (!inDoorReminderWindow(at, now)) continue
    const payload = doorReminderPush(b.event.title, istClock(at), b.event.id)
    const people = new Set<string>([b.userId, ...b.companionTags.map((t: { taggedUserId: string }) => t.taggedUserId)])
    for (const userId of people) {
      try {
        await sendPushToUser(userId, payload)
        sent++
      } catch (err) {
        console.error('[door-release] reminder push failed', err)
      }
    }
  }
  return sent
}
