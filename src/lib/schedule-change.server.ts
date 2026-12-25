// B4 part 2 (23 Dec 2026, Hitesh) - the organiser changes an event's date,
// time or city. Rule and copy: src/lib/venue-change-refund.ts.
//   - plan: who would be offered a full refund (count + up to ₹X) so the
//     organiser confirms before saving;
//   - backfill: older bookings (agreedStartAt null) get the OLD values, in
//     the same transaction as the change, before it is saved;
//   - notify: one push per holder and per guest, after the save.
import prisma from '@/lib/prisma'
import { holdingBookingWhere } from '@/lib/event-occupancy'
import { sendPushToUser } from '@/lib/push'
import { eventStartInstant } from '@/lib/refund-policy'
import {
  type AgreedSchedule,
  agreedScheduleOf,
  scheduleChangeKind,
  scheduleChangePush,
  scheduleChangeRefundOffer,
  venueChangeRefundAmount,
} from '@/lib/venue-change-refund'

const ACTIVE_HOLDER = { status: 'CONFIRMED', checkedInAt: null } as const

export async function eventSchedule(ev: { date: Date; startTime: string; venueId: string | null }): Promise<AgreedSchedule> {
  const venue = ev.venueId ? await prisma.venue.findUnique({ where: { id: ev.venueId }, select: { city: true } }) : null
  return { startAt: eventStartInstant(ev.date, ev.startTime), city: venue?.city ?? null }
}

export type ScheduleChangePlan = { kind: 'offer' | 'push_only' | 'none'; old: AgreedSchedule; next: AgreedSchedule; count: number; maxAmount: number; artists?: number }

/** What saving `next` would do: offer count and the most that could be refunded (all of it, fee incl.). */
export async function planScheduleChange(eventId: string, old: AgreedSchedule, next: AgreedSchedule, now: Date): Promise<ScheduleChangePlan> {
  const kind = scheduleChangeKind(old, next)
  if (kind === 'none') return { kind, old, next, count: 0, maxAmount: 0, artists: 0 }
  const rows = await prisma.booking.findMany({
    where: { eventId, ...ACTIVE_HOLDER },
    select: { status: true, checkedInAt: true, agreedStartAt: true, agreedCity: true, totalAmount: true, paymentMethod: true },
  })
  let count = 0
  let maxAmount = 0
  for (const b of rows) {
    const offer = scheduleChangeRefundOffer({
      bookingStatus: b.status,
      checkedInAt: b.checkedInAt,
      agreedStartAt: b.agreedStartAt ?? old.startAt,
      agreedCity: b.agreedStartAt ? b.agreedCity : old.city,
      eventStart: next.startAt,
      eventCity: next.city,
      lastChangeAt: now,
      now,
    })
    if (!offer.open) continue
    count++
    maxAmount += venueChangeRefundAmount(b)
  }
  // Batch 4 C item 4 - every active lineup row gets the same offer; an
  // online buy-in comes back from the organiser's Razorpay account.
  const slots = await prisma.performance.findMany({
    where: { eventId, cancelledAt: null },
    select: { agreedStartAt: true, agreedCity: true, compensationType: true, buyInAmount: true, onlinePaymentId: true, onlineAmountPaise: true, onlineRefundStatus: true },
  })
  let artists = 0
  for (const r of slots) {
    const offer = scheduleChangeRefundOffer({
      bookingStatus: 'CONFIRMED', checkedInAt: null,
      agreedStartAt: r.agreedStartAt ?? old.startAt, agreedCity: r.agreedStartAt ? r.agreedCity : old.city,
      eventStart: next.startAt, eventCity: next.city, lastChangeAt: now, now,
    })
    if (!offer.open) continue
    artists++
    if (r.compensationType === 'BUY_IN' && r.onlinePaymentId && !r.onlineRefundStatus) maxAmount += Math.round((r.onlineAmountPaise ?? 0) / 100)
  }
  return { kind, old, next, count, maxAmount, artists }
}

/** Older bookings: store the OLD values as agreed. Call inside the change's transaction, before saving it. */
export async function backfillAgreedSchedule(tx: { booking: { updateMany: (a: unknown) => Promise<unknown> }; performance?: { updateMany: (a: unknown) => Promise<unknown> } }, eventId: string, old: AgreedSchedule): Promise<void> {
  await tx.booking.updateMany({
    where: { eventId, agreedStartAt: null, status: { in: ['PENDING', 'CONFIRMED'] } },
    data: { agreedStartAt: old.startAt, agreedCity: old.city },
  })
  // Batch 4 C item 3 - every active lineup row (free, fee or buy-in) too.
  if (tx.performance) {
    await tx.performance.updateMany({
      where: { eventId, agreedStartAt: null, cancelledAt: null },
      data: { agreedStartAt: old.startAt, agreedCity: old.city },
    })
  }
}

/** One push per holder (CONFIRMED, not checked in) and per guest. */
export async function notifyScheduleChange(p: { eventId: string; eventTitle: string; plan: ScheduleChangePlan; changedAt: Date }): Promise<number> {
  if (p.plan.kind === 'none') return 0
  const rows = await prisma.booking.findMany({
    where: { eventId: p.eventId, ...ACTIVE_HOLDER },
    select: {
      userId: true, status: true, checkedInAt: true, agreedStartAt: true, agreedCity: true,
      companionTags: { where: { status: 'ACCEPTED' }, select: { taggedUserId: true } },
    },
  })
  let sent = 0
  for (const b of rows) {
    const offer = scheduleChangeRefundOffer({
      bookingStatus: b.status, checkedInAt: b.checkedInAt, agreedStartAt: b.agreedStartAt, agreedCity: b.agreedCity,
      eventStart: p.plan.next.startAt, eventCity: p.plan.next.city, lastChangeAt: p.changedAt, now: p.changedAt,
    })
    const from = b.agreedStartAt ?? p.plan.old.startAt
    const fromCity = b.agreedStartAt ? b.agreedCity : p.plan.old.city
    // Already agreed to these values (kept earlier, or changed back): nothing to tell.
    if (scheduleChangeKind({ startAt: from, city: fromCity }, p.plan.next) === 'none' && p.plan.kind !== 'push_only') continue
    // Batch 2 (24 Dec) - "from" is what this holder agreed to, so a date move
    // saved just before a city move (edit page: event first, then venue)
    // still reads "moved from <old date> to <new date> to <new city>" in one push.
    const base = { eventTitle: p.eventTitle, from, to: p.plan.next.startAt, fromCity, toCity: p.plan.next.city, until: offer.open ? offer.until : null }
    try {
      await sendPushToUser(b.userId, scheduleChangePush(base))
      sent++
    } catch (err) {
      console.error('[schedule-change] push failed', { eventId: p.eventId }, err)
    }
    for (const t of b.companionTags) {
      await sendPushToUser(t.taggedUserId, scheduleChangePush({ ...base, guest: true })).catch(() => {})
    }
  }
  // Batch 4 C item 4 - one push per artist in the lineup (free, fee or
  // buy-in): with the offer "Stay, or leave ... by {time}"; a move of 45
  // minutes or less: the new time only, no offer.
  const slots = await prisma.performance.findMany({
    where: { eventId: p.eventId, cancelledAt: null },
    select: { agreedStartAt: true, agreedCity: true, artist: { select: { userId: true } } },
  })
  const pushed = new Set<string>()
  for (const r of slots) {
    if (pushed.has(r.artist.userId)) continue
    pushed.add(r.artist.userId)
    const offer = scheduleChangeRefundOffer({
      bookingStatus: 'CONFIRMED', checkedInAt: null, agreedStartAt: r.agreedStartAt, agreedCity: r.agreedCity,
      eventStart: p.plan.next.startAt, eventCity: p.plan.next.city, lastChangeAt: p.changedAt, now: p.changedAt,
    })
    const from = r.agreedStartAt ?? p.plan.old.startAt
    const fromCity = r.agreedStartAt ? r.agreedCity : p.plan.old.city
    try {
      await sendPushToUser(r.artist.userId, scheduleChangePush({ eventTitle: p.eventTitle, from, to: p.plan.next.startAt, fromCity, toCity: p.plan.next.city, until: offer.open ? offer.until : null, artist: true }))
      sent++
    } catch (err) {
      console.error('[schedule-change] artist push failed', { eventId: p.eventId }, err)
    }
  }
  return sent
}

/**
 * Batch 4 C item 2 - has anyone booked: a CONFIRMED ticket still holding
 * its seats (not door-released), a PENDING one whose hold has not expired,
 * or a lineup slot not cancelled.
 */
export async function eventHasBookings(eventId: string, now: Date): Promise<boolean> {
  const [tickets, slots] = await Promise.all([
    prisma.booking.count({ where: { eventId, ...holdingBookingWhere(now) } }),
    prisma.performance.count({ where: { eventId, cancelledAt: null } }),
  ])
  return tickets + slots > 0
}

type EventReader = { event: { findUnique: (a: any) => Promise<any> } }

/**
 * Batch 4 C item 3 - the start and city a new lineup row agrees to: the
 * event's CURRENT values, read inside the creating transaction. Every one
 * of the five places that create a Performance spreads this into its data.
 */
export async function lineupAgreedSchedule(tx: EventReader, eventId: string): Promise<{ agreedStartAt: Date; agreedCity: string | null } | Record<string, never>> {
  const ev = await tx.event.findUnique({ where: { id: eventId }, select: { date: true, startTime: true, venue: { select: { city: true } } } })
  return ev ? agreedScheduleOf(ev) : {}
}
