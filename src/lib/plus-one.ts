import prisma from '@/lib/prisma'
import { after } from 'next/server'
import { deliverTicket } from '@/lib/ticket-delivery'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { OCCUPANCY_BOOKING_SELECT, PLUS_ONE_SECTION, holdingBookingWhere, seatsHeld, toOccupancyBooking } from '@/lib/event-occupancy'
import { personSeatCapError, personSeatsHeld, plusOneSeatCost } from '@/lib/seat-rule'

export async function getPlusOneStatus(userId: string | null, performanceId: string) {
  const performance = await prisma.performance.findUnique({
    where: { id: performanceId },
    include: { event: { select: { plusOnesRequired: true } } },
  })
  if (!performance) return null

  const confirmedCount = await prisma.plusOne.count({ where: { performanceId } })
  const alreadyConfirmed = userId
    ? !!(await prisma.plusOne.findUnique({ where: { userId_performanceId: { userId, performanceId } } }))
    : false

  return {
    required: performance.event.plusOnesRequired,
    confirmedCount,
    fulfilled: confirmedCount >= performance.event.plusOnesRequired,
    alreadyConfirmed,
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

  const existing = await prisma.plusOne.findUnique({
    where: { userId_performanceId: { userId, performanceId } },
  })
  if (existing) return { error: 'Already confirmed', status: 409 }

  const confirmedCount = await prisma.plusOne.count({ where: { performanceId } })
  if (confirmedCount >= performance.event.plusOnesRequired) {
    return { error: 'This artist already has enough support confirmed', status: 409 }
  }

  let booking = await prisma.booking.findFirst({
    where: { userId, eventId: performance.eventId, status: 'CONFIRMED' },
  })

  const eventId = performance.eventId
  const totalSeats = performance.event.totalSeats
  const venueId = performance.event.venueId

  let isNewBooking = false
  if (!booking) {
    type BookingRow = Awaited<ReturnType<typeof prisma.booking.create>>
    const created: BookingRow | { capError: string } | null = await prisma.$transaction(async (tx: any) => {
      const now = new Date()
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
      if (held + 1 > capacity) return null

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
      if (capError) return { capError }

      return tx.booking.create({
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
    })
    if (!created) {
      return { error: 'This event is sold out', status: 409 }
    }
    if ('capError' in created) {
      return { error: created.capError, status: 409 }
    }
    booking = created
    await ensureTicketCode(booking.id)
    isNewBooking = true
  }

  await prisma.plusOne.create({
    data: { userId, performanceId, bookingId: booking.id },
  })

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

  return {
    result: { confirmedCount: newCount, required, alreadyConfirmed: true, fulfilled: newCount >= required },
  }
}
