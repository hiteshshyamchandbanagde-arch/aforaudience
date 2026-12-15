import prisma from '@/lib/prisma'
import { after } from 'next/server'
import { deliverTicket } from '@/lib/ticket-delivery'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { OCCUPANCY_BOOKING_SELECT, PLUS_ONE_SECTION, holdingBookingWhere, seatsHeld, toOccupancyBooking } from '@/lib/event-occupancy'
import { personSeatCapError, personSeatsHeld, plusOneSeatCost } from '@/lib/seat-rule'
import { LIVE_PERFORMANCE_WHERE, plusOneConflict, plusOneConflictMessage, supportingPledge, type PlusOnePledgeRow } from '@/lib/plus-one-rule'

// BUG-2612-017 - every +1 this user holds on this event, with the artist's
// public display name (never the username) and the booking's hold state.
async function loadPledges(db: { plusOne: Pick<typeof prisma.plusOne, 'findMany'> }, userId: string, eventId: string): Promise<PlusOnePledgeRow[]> {
  const rows = await db.plusOne.findMany({
    where: { userId, performance: { eventId } },
    orderBy: { createdAt: 'asc' },
    select: {
      performanceId: true,
      performance: { select: { eventId: true, artist: { select: { user: { select: { displayName: true } } } } } },
      booking: { select: { status: true, expiresAt: true } },
    },
  })
  return rows.map((r) => ({
    performanceId: r.performanceId,
    eventId: r.performance.eventId,
    artistDisplayName: r.performance.artist?.user?.displayName ?? null,
    booking: { status: r.booking.status, expiresAt: r.booking.expiresAt },
  }))
}

// BUG-2612-017 rule 2 - is this user the artist of a live Performance on
// this event (on the lineup, not cancelled)?
async function isPerformingIn(db: { performance: Pick<typeof prisma.performance, 'count'> }, userId: string, eventId: string): Promise<boolean> {
  const n = await db.performance.count({ where: { eventId, ...LIVE_PERFORMANCE_WHERE, artist: { userId } } })
  return n > 0
}

// BUG-2612-017 rule 3 - the user has an Artist row (regardless of the role
// they're currently using).
async function hasArtistProfile(db: { artist: Pick<typeof prisma.artist, 'count'> }, userId: string): Promise<boolean> {
  return (await db.artist.count({ where: { userId } })) > 0
}

export async function getPlusOneStatus(userId: string | null, performanceId: string) {
  const performance = await prisma.performance.findUnique({
    where: { id: performanceId },
    include: { event: { select: { plusOnesRequired: true, plusOneAudienceOnly: true } }, artist: { select: { userId: true } } },
  })
  if (!performance) return null

  const confirmedCount = await prisma.plusOne.count({ where: { performanceId } })
  const alreadyConfirmed = userId
    ? !!(await prisma.plusOne.findUnique({ where: { userId_performanceId: { userId, performanceId } } }))
    : false

  // BUG-2612-017 - the signed-in user's own +1 on this event (if any), so
  // the lineup can swap the other artists' buttons for a quiet line, and
  // whether this row is their own performance. Only their own data.
  let supportingArtist: { performanceId: string; name: string | null } | null = null
  let isPerforming = false
  let audienceOnlyBlocked = false
  if (userId) {
    const pledge = supportingPledge(performance.eventId, await loadPledges(prisma, userId, performance.eventId), new Date())
    if (pledge) supportingArtist = { performanceId: pledge.performanceId, name: pledge.artistDisplayName }
    // Rule 2 - a performer on this lineup sees no "I'll be there" button.
    isPerforming = await isPerformingIn(prisma, userId, performance.eventId)
    // Rule 3 - organiser's "audience only" switch blocks anyone with an
    // Artist row (not the account's current role).
    audienceOnlyBlocked = performance.event.plusOneAudienceOnly && (await hasArtistProfile(prisma, userId))
  }

  return {
    required: performance.event.plusOnesRequired,
    confirmedCount,
    fulfilled: confirmedCount >= performance.event.plusOnesRequired,
    alreadyConfirmed,
    supportingArtist,
    isOwnPerformance: !!userId && performance.artist.userId === userId,
    isPerforming,
    audienceOnly: performance.event.plusOneAudienceOnly,
    audienceOnlyBlocked,
  }
}

// Confirms userId as a +1 for the given Performance. Reuses an existing
// CONFIRMED booking for the same event if the user has one (no duplicate
// seat consumed, no duplicate ticket) - otherwise issues a real ₹0 comp
// booking through the same check-in/QR flow as any paid ticket, since a
// pledge with nothing scannable at the door doesn't solve the artist's
// actual problem. Capped at Event.plusOnesRequired for that Performance -
// best-effort under concurrent confirms (a rare race could let one extra
// through, which is harmless). BUG-2612-009: a new comp booking takes one
// "General" place (`seats: { General: 1 }`) and is refused when the event is
// full by the same live occupancy rule POST /api/bookings uses
// (src/lib/event-occupancy.ts) - Event.availableSeats is no longer touched,
// it was never a live count (normal bookings never decremented it).
export async function confirmPlusOne(userId: string, performanceId: string) {
  const performance = await prisma.performance.findUnique({
    where: { id: performanceId },
    include: { event: true, artist: { select: { userId: true } } },
  })
  if (!performance) return { error: 'Performance not found', status: 404 }
  if (performance.event.plusOnesRequired === 0) {
    return { error: 'This event does not require a +1', status: 400 }
  }

  const eventId = performance.eventId
  const totalSeats = performance.event.totalSeats
  const venueId = performance.event.venueId

  // BUG-2612-017 - the rule check, any comp booking and the PlusOne row all
  // run under one per-user-per-event advisory lock in one transaction, so a
  // double tap (or two tabs) on two artists can't both get through, and a
  // refused confirm never leaves a booking or ticket behind.
  type BookingRow = Awaited<ReturnType<typeof prisma.booking.create>>
  type Outcome =
    | { error: string; status: number }
    | { booking: BookingRow; isNewBooking: boolean; confirmedCount: number }
  const outcome: Outcome = await prisma.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plus-one:${userId}:${eventId}`}))`
    const now = new Date()

    const existing = await tx.plusOne.findUnique({
      where: { userId_performanceId: { userId, performanceId } },
    })
    if (existing) return { error: 'Already confirmed', status: 409 }

    const pledges = await loadPledges(tx, userId, eventId)
    const performing = await isPerformingIn(tx, userId, eventId)
    // Read the switch inside the transaction, next to the rule check.
    const audienceOnly = !!(await tx.event.findUnique({ where: { id: eventId }, select: { plusOneAudienceOnly: true } }))?.plusOneAudienceOnly
    const artistProfile = audienceOnly ? await hasArtistProfile(tx, userId) : false
    const conflict = plusOneConflict(userId, { id: performanceId, eventId, artistUserId: performance.artist.userId }, pledges, now, { performing, audienceOnly, hasArtistProfile: artistProfile })
    if (conflict) return { error: plusOneConflictMessage(conflict), status: 409 }

    const confirmedCount = await tx.plusOne.count({ where: { performanceId } })
    if (confirmedCount >= performance.event.plusOnesRequired) {
      return { error: 'This artist already has enough support confirmed', status: 409 }
    }

    let booking: BookingRow | null = await tx.booking.findFirst({
      where: { userId, eventId: performance.eventId, status: 'CONFIRMED' },
    })

    let isNewBooking = false
    if (!booking) {
      const venue = venueId
        ? await tx.venue.findUnique({ where: { id: venueId }, select: { seatingMode: true } })
        : null
      const rows = await tx.booking.findMany({
        where: { eventId, ...holdingBookingWhere(now) },
        select: OCCUPANCY_BOOKING_SELECT,
      })
      let capacity = totalSeats
      let held = seatsHeld(rows.map(toOccupancyBooking), now)
      if (venue?.seatingMode === 'NUMBERED' && venueId) {
        // NUMBERED: real seats are BookingSeat rows; +1 comp bookings
        // (counted by seatsHeld above) take a place on top of them.
        capacity = await tx.seat.count({ where: { venueId } })
        held += await tx.bookingSeat.count({ where: { booking: { eventId, ...holdingBookingWhere(now) } } })
      }
      if (held + 1 > capacity) return { error: 'This event is sold out', status: 409 }

      // BUG-2612-010 - per-person cap: a new comp booking is the
      // supporter's own seat (plusOneSeatCost(false) = 1). With a CONFIRMED
      // booking the pledge attaches to it above and adds no seat, so it is
      // allowed even at the cap; here (no confirmed booking, e.g. a pending
      // one) it is refused when it would take them past the cap.
      const mine = await tx.booking.findMany({
        where: { eventId, userId, ...holdingBookingWhere(now) },
        select: { ...OCCUPANCY_BOOKING_SELECT, id: true, userId: true },
      })
      const mineHeld = personSeatsHeld(
        userId,
        mine.map((r: any) => ({ ...toOccupancyBooking(r), id: r.id, userId: r.userId })),
        [],
        now
      )
      const capError = personSeatCapError(performance.event, mineHeld, plusOneSeatCost(false))
      if (capError) return { error: capError, status: 409 }

      booking = await tx.booking.create({
        data: {
          userId,
          eventId,
          seats: { [PLUS_ONE_SECTION]: 1 },
          subtotalAmount: 0,
          bookingFeeAmount: 0,
          totalAmount: 0,
          status: 'CONFIRMED',
        },
      })
      isNewBooking = true
    }

    await tx.plusOne.create({
      data: { userId, performanceId, bookingId: booking!.id },
    })
    return { booking: booking!, isNewBooking, confirmedCount }
  })
  if ('error' in outcome) return outcome
  const { booking, isNewBooking, confirmedCount } = outcome
  if (isNewBooking) await ensureTicketCode(booking.id)

  if (isNewBooking) {
    const bookingId = booking.id
    after(() => deliverTicket(bookingId))
  }

  const newCount = confirmedCount + 1
  const supporter = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, displayName: true } })
  const supporterName = supporter?.displayName || supporter?.name || 'Someone'
  const required = performance.event.plusOnesRequired
  const eventTitle = performance.event.title
  const artistUserId = performance.artist.userId

  notifyAfterResponse(async () => {
    await sendPushToUser(artistUserId, {
      title: newCount >= required ? "You're fully supported!" : 'New +1 confirmed',
      body:
        newCount >= required
          ? `${supporterName} confirmed - you've got all ${required} supporter${required === 1 ? '' : 's'} you need for ${eventTitle}.`
          : `${supporterName} confirmed as your +1 for ${eventTitle}. ${newCount}/${required} confirmed.`,
      url: '/dashboard/artist',
    })
  }, 'plus-one-confirmed')

  const supporting = await prisma.user.findUnique({ where: { id: artistUserId }, select: { displayName: true } })
  return {
    result: {
      confirmedCount: newCount,
      required,
      alreadyConfirmed: true,
      fulfilled: newCount >= required,
      supportingArtist: { performanceId, name: supporting?.displayName ?? null },
      isOwnPerformance: false,
      isPerforming: false,
      audienceOnly: performance.event.plusOneAudienceOnly,
      audienceOnlyBlocked: false,
    },
  }
}
