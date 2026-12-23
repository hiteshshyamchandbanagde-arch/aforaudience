// B4 C (23 Dec 2026) - cron pass: auto-cancel an event whose confirmed venue
// was lost and not replaced in time (rule + boundaries in
// venue-lost-auto-cancel.ts). The cancel goes through cancelEvent, the SAME
// code as the organiser's Cancel event (full refunds incl. the fee, artists'
// buy-ins, guests, notices), with by: 'system' so no notice says the
// organiser cancelled. Idempotent: cancelEvent's guarded flip cancels once,
// and a CANCELLED event is never picked again. Small batch per run.
import prisma from '@/lib/prisma'
import { sendPushToUser } from '@/lib/push'
import { formatDate } from '@/lib/format-date'
import { eventStartInstant } from '@/lib/refund-policy'
import { cancelEvent } from '@/lib/event-cancel.server'
import {
  AUTO_CANCEL_DAYS_BEFORE,
  AUTO_CANCEL_REASON,
  autoCancelReminderPush,
  remindersSentBefore,
  venueLostAt,
  venueLostAutoCancelAt,
  venueLostAutoCancelDecision,
} from '@/lib/venue-lost-auto-cancel'

const BATCH = 10
const D = 24 * 60 * 60 * 1000

export async function venueLostAutoCancelPass(now: Date): Promise<{ cancelled: number; reminded: number; blocked: number }> {
  const out = { cancelled: 0, reminded: 0, blocked: 0 }
  // Any deadline is at most 7 days before the show; look 7 days + the
  // 3-day reminder (+1 day slack) ahead.
  const horizon = new Date(now.getTime() + (AUTO_CANCEL_DAYS_BEFORE + 4) * D)
  // Only events that once had a confirmed venue booking (no Event ->
  // VenueBooking relation: two queries).
  const window = await prisma.event.findMany({
    where: { status: { notIn: ['CANCELLED', 'COMPLETED'] }, date: { gte: new Date(now.getTime() - D), lte: horizon } },
    select: { id: true },
  })
  if (window.length === 0) return out
  const vb = await prisma.venueBooking.findMany({
    where: { eventId: { in: window.map((e) => e.id) }, confirmedAt: { not: null }, status: { in: ['CANCELLED', 'REFUNDED'] } },
    select: { eventId: true },
    distinct: ['eventId'],
    take: 50,
  })
  const ids = vb.map((r) => r.eventId).filter((x): x is string => !!x)
  if (ids.length === 0) return out
  const [eventRows, vbRows] = await Promise.all([
    prisma.event.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, date: true, startTime: true, status: true, organiserId: true, organiser: { select: { userId: true } } },
      orderBy: { date: 'asc' },
    }),
    prisma.venueBooking.findMany({ where: { eventId: { in: ids } }, select: { eventId: true, status: true, confirmedAt: true, cancelledAt: true } }),
  ])
  const events = eventRows.map((e) => ({ ...e, venueBookings: vbRows.filter((r) => r.eventId === e.id) }))
  let cancels = 0
  for (const ev of events) {
    const eventStart = eventStartInstant(ev.date, ev.startTime)
    const lostAt = venueLostAt(ev.venueBookings)
    const at = lostAt ? venueLostAutoCancelAt(eventStart, lostAt) : null
    const remindersSent = lostAt && at ? remindersSentBefore({ at, lostAt, now }) : []
    const d = venueLostAutoCancelDecision({ eventStatus: ev.status, eventStart, venueBookings: ev.venueBookings, now, remindersSent })
    if (d.action === 'remind') {
      try {
        await sendPushToUser(ev.organiser.userId, autoCancelReminderPush({ eventId: ev.id, eventTitle: ev.title, daysLeft: d.daysLeft, atLabel: formatDate(d.at, 'medium', 'en') }))
        out.reminded++
      } catch (err) {
        console.error('[venue-lost-auto-cancel] reminder failed', { eventId: ev.id }, err)
      }
    } else if (d.action === 'cancel' && cancels < BATCH) {
      cancels++
      const r = await cancelEvent({ event: ev, reason: AUTO_CANCEL_REASON, byUserId: null, by: 'system' })
      if (!r.ok) {
        out.blocked++
        console.error('[venue-lost-auto-cancel] blocked: online-paid tickets not refundable', { eventId: ev.id, onlinePaid: r.onlinePaid })
      } else if (!r.noop) {
        out.cancelled++
        console.info('[audit] venue-lost-auto-cancel', JSON.stringify({ eventId: ev.id, at: now.toISOString(), deadline: d.at.toISOString(), counts: r.counts }))
      }
    }
  }
  return out
}
