// B3 (23 Dec) - server side of the one-seat rule and "guests follow the
// ticket". Pure rules live in guest-seat.ts.
import prisma from '@/lib/prisma'
import { sendPushToUser } from '@/lib/push'
import { personName } from '@/lib/push-messages'
import { formatDate } from '@/lib/format-date'
import { hasSeatForEvent, generateGuestCode, seatCancelledPush, type SeatCancelCause } from '@/lib/guest-seat'

/** Does this user hold a seat for the event (own CONFIRMED booking or ACCEPTED tag on a CONFIRMED booking)? */
export async function userHasSeat(userId: string, eventId: string, opts: { excludeTagId?: string } = {}): Promise<boolean> {
  const [ownBookings, tags] = await Promise.all([
    prisma.booking.findMany({ where: { userId, eventId, status: 'CONFIRMED' }, select: { status: true } }),
    prisma.companionTag.findMany({
      where: { taggedUserId: userId, status: 'ACCEPTED', booking: { eventId }, ...(opts.excludeTagId ? { NOT: { id: opts.excludeTagId } } : {}) },
      select: { status: true, booking: { select: { status: true } } },
    }),
  ])
  return hasSeatForEvent({
    ownBookings,
    acceptedTags: tags.map((t: { status: string; booking: { status: string } }) => ({ status: t.status, bookingStatus: t.booking.status })),
  })
}

/** The accepted guest seat (if any) this user holds on someone else's CONFIRMED booking for the event. */
export async function acceptedGuestSeat(userId: string, eventId: string) {
  return prisma.companionTag.findFirst({
    where: { taggedUserId: userId, status: 'ACCEPTED', booking: { eventId, status: 'CONFIRMED', NOT: { userId } } },
    include: { taggedBy: { select: { id: true, name: true, displayName: true } } },
  })
}

/** Lazily give an ACCEPTED tag its guest code (unique index + retry). */
export async function ensureGuestCode(tagId: string): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const tag = await prisma.companionTag.findUnique({ where: { id: tagId }, select: { guestCode: true, status: true } })
    if (!tag || tag.status !== 'ACCEPTED') return null
    if (tag.guestCode) return tag.guestCode
    try {
      const r = await prisma.companionTag.updateMany({ where: { id: tagId, guestCode: null }, data: { guestCode: generateGuestCode() } })
      if (r.count === 0) continue
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err
    }
  }
  const t = await prisma.companionTag.findUnique({ where: { id: tagId }, select: { guestCode: true } })
  return t?.guestCode ?? null
}

/**
 * Called once when a booking becomes CONFIRMED (from deliverTicket's
 * single-flight claim). Never throws.
 *  - B1: guests tagged at checkout are told only now.
 *  - A3: if the buyer was an accepted guest on another booking for this
 *    event, that guest seat goes back to its host, who is told.
 */
export async function onBookingConfirmedGuests(bookingId: string): Promise<void> {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        status: true, userId: true, eventId: true,
        user: { select: { name: true, displayName: true } },
        event: { select: { title: true } },
        companionTags: { where: { status: 'PENDING' }, select: { taggedUserId: true } },
      },
    })
    if (!booking || booking.status !== 'CONFIRMED') return
    const buyer = personName(booking.user)
    await Promise.all(
      booking.companionTags.map((t: { taggedUserId: string }) =>
        sendPushToUser(t.taggedUserId, {
          title: "You've been tagged",
          body: `${buyer} tagged you as their companion for ${booking.event.title}. Confirm on your Tickets page.`,
          url: '/tickets',
        }).catch(() => {})
      )
    )
    const guestSeats = await prisma.companionTag.findMany({
      where: { taggedUserId: booking.userId, status: 'ACCEPTED', checkedInAt: null, booking: { eventId: booking.eventId, NOT: { id: bookingId } } },
      select: { id: true, taggedByUserId: true },
    })
    for (const g of guestSeats) {
      await prisma.companionTag.update({ where: { id: g.id }, data: { status: 'DECLINED', respondedAt: new Date() } })
      await sendPushToUser(g.taggedByUserId, {
        title: 'Guest seat free again',
        body: `${buyer} bought their own ticket for ${booking.event.title}, so their guest seat is yours again.`,
        url: '/tickets',
      }).catch(() => {})
    }
  } catch (err) {
    console.error('[guest-seat] onBookingConfirmedGuests failed', err)
  }
}

/**
 * B2: booking cancelled/refunded - every live guest is told their seat is gone,
 * with who cancelled it (B9-9: never names the host unless the host did it).
 * B4 part 2 - `reason`: why the host left (venue / date, time or city change).
 * Never throws.
 */
export async function notifyGuestsOfCancel(bookingId: string, cause: SeatCancelCause, reason?: 'venue_changed' | 'schedule_changed' | null): Promise<void> {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        ticketCode: true,
        user: { select: { name: true, displayName: true } },
        event: { select: { title: true, date: true } },
        companionTags: { where: { status: { in: ['PENDING', 'ACCEPTED'] } }, select: { taggedUserId: true } },
      },
    })
    // Never confirmed (no ticket code was ever issued): the guest never saw a request.
    if (!booking || !booking.ticketCode) return
    const body = seatCancelledPush(cause, personName(booking.user), booking.event.title, formatDate(booking.event.date, 'withWeekday'), reason)
    await Promise.all(
      booking.companionTags.map((t: { taggedUserId: string }) =>
        sendPushToUser(t.taggedUserId, { title: 'Guest seat cancelled', body, url: '/tickets' }).catch(() => {})
      )
    )
  } catch (err) {
    console.error('[guest-seat] notifyGuestsOfCancel failed', err)
  }
}
