// Batch 3 item 1 (decided 23 Dec 2026) - the organiser changed date or time
// after the venue owner accepted (not paid): in the event's own save
// transaction the venue booking goes back to awaiting acceptance with the
// new dates, hours, rate and amount (pendingHireUpdate, the same code that
// re-prices a request not answered yet), and the owner is told the old and
// the new date and time. The slot-overlap check runs before anything is saved.
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { pendingHireUpdate } from '@/lib/venue-hire-snapshot'
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { bookingLockState, venueEditLockState, REAPPROVAL_RESET, reapprovalPush, VENUE_PAID_LOCKED, VENUE_PAID_LOCKED_MESSAGE } from '@/lib/venue-edit-lock'
import { formatDate, formatTimeRange } from '@/lib/format-date'

export type ReapprovalRow = Awaited<ReturnType<typeof loadReapprovalRows>>[number]

/** Accepted-not-paid venue bookings of the event. */
export async function loadReapprovalRows(eventId: string) {
  const rows = await prisma.venueBooking.findMany({
    where: { eventId, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' },
    include: { venue: { select: { name: true, rateType: true, hourlyRate: true, dailyRate: true, minDurationHours: true, owner: { select: { userId: true } } } } },
  })
  return rows.filter((r) => bookingLockState(r) === 'accepted_unpaid')
}

/** First booking whose new slot overlaps a CONFIRMED booking at the same venue, else null. */
export async function reapprovalSlotConflict(rows: ReapprovalRow[], slot: { date: Date; startTime: string; endTime: string }): Promise<{ id: string } | null> {
  for (const r of rows) {
    const hit = await findVenueSlotConflict({ id: r.id, venueId: r.venueId, fromDate: slot.date, toDate: slot.date, event: slot })
    if (hit) return hit
  }
  return null
}

// Batch 3 part C item 2 (24 Dec 2026) - the venue payment wins over a
// date change racing it. The first check (before the transaction) can be
// stale: the owner accepted and got paid, or the accepted booking got paid,
// in between. Thrown inside the save transaction, so nothing is saved and
// no push is sent; the route answers 409 VENUE_PAID_LOCKED.
export class VenuePaidLockedError extends Error {
  readonly body: { error: string; code: typeof VENUE_PAID_LOCKED; fields: string[] }
  constructor(fields: string[]) {
    super(VENUE_PAID_LOCKED_MESSAGE)
    this.body = { error: VENUE_PAID_LOCKED_MESSAGE, code: VENUE_PAID_LOCKED, fields }
  }
}

export const VENUE_LOCK_SELECT = { status: true, directPayStatus: true, cancelledBy: true, confirmedAt: true, onlineRefundStatus: true, onlinePaidAt: true } as const

/**
 * Inside the save transaction, whenever date, start, end or venue change:
 * lock the event's venue booking rows and re-read their state.
 */
export async function assertVenueStillUnpaid(tx: any, eventId: string, fields: string[]): Promise<void> {
  if (fields.length === 0) return
  await tx.$queryRaw`SELECT id FROM "VenueBooking" WHERE "eventId" = ${eventId} FOR UPDATE`
  const rows = await tx.venueBooking.findMany({ where: { eventId }, select: VENUE_LOCK_SELECT })
  if (venueEditLockState(rows) === 'paid') throw new VenuePaidLockedError(fields)
}

/** After applyReapproval: a row it skipped was paid (or changed) meanwhile, so the whole save is refused. */
export function assertAllReapproved(rows: ReapprovalRow[], done: string[], fields: string[]): void {
  if (done.length < rows.length) throw new VenuePaidLockedError(fields)
}

/** Inside the event save transaction. Guarded on AWAITING_PAYMENT, so a payment racing the edit wins. */
export async function applyReapproval(tx: any, rows: ReapprovalRow[], slot: { date: Date; startTime: string; endTime: string }): Promise<string[]> {
  const done: string[] = []
  for (const r of rows) {
    const reset = { ...r, ...REAPPROVAL_RESET }
    const price = pendingHireUpdate(reset, r.venue, slot.startTime, slot.endTime) ?? {}
    const res = await tx.venueBooking.updateMany({
      where: { id: r.id, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' },
      data: { ...REAPPROVAL_RESET, fromDate: slot.date, toDate: slot.date, ...price },
    })
    if (res.count > 0) done.push(r.id)
  }
  return done
}

const when = (date: Date | string, start: string, end: string) => `${formatDate(date, 'medium')}, ${formatTimeRange(start, end)}`

/** After the response: one push per venue owner whose booking went back for approval. */
export function notifyReapproval(rows: ReapprovalRow[], ids: string[], p: { eventTitle: string; old: { date: Date; startTime: string; endTime: string }; next: { date: Date; startTime: string; endTime: string } }): void {
  const owners = new Set(rows.filter((r) => ids.includes(r.id)).map((r) => r.venue.owner.userId).filter(Boolean))
  if (owners.size === 0) return
  const payload = reapprovalPush({ eventTitle: p.eventTitle, oldWhen: when(p.old.date, p.old.startTime, p.old.endTime), newWhen: when(p.next.date, p.next.startTime, p.next.endTime) })
  notifyAfterResponse(async () => {
    for (const userId of owners) await sendPushToUser(userId, payload)
  }, 'venue-reapproval')
}
