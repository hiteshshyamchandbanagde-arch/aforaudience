// GEN-2612-021 - tell the organiser when an audience member cancels:
// "<Name> cancelled 2 seats for <event> (<date>). <left> seats left."
// Sent after the response (notifyAfterResponse) and never throws into the
// cancel: a failed push must not fail the cancellation.
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { buildBookingCancelledPush, personName } from '@/lib/push-messages'
import { bookingSections, holdingBookingWhere } from '@/lib/event-occupancy'
import { bookingSeatCount } from '@/lib/contribution-line'
import { formatDate } from '@/lib/format-date'
import { notifyGuestsOfCancel } from '@/lib/guest-seat.server'

export function notifyOrganiserOfCancel(bookingId: string, reason?: 'venue_changed' | 'schedule_changed' | null): void {
  // B3 B2 (23 Dec) - the booking's guests lose their seat with it.
  // B4 part 2 - and are told the true reason after a venue / schedule change.
  notifyAfterResponse(() => notifyGuestsOfCancel(bookingId, 'HOST', reason), 'guest-seat-cancelled')
  notifyAfterResponse(async () => {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        status: true,
        seats: true,
        totalAmount: true,
        refundAmount: true,
        user: { select: { displayName: true, name: true } },
        event: { select: { id: true, title: true, date: true, totalSeats: true, organiser: { select: { userId: true } } } },
        _count: { select: { bookingSeats: true, plusOnes: true } },
      },
    })
    if (!booking?.event.organiser?.userId) return
    const seatsOf = (b: { status: string; seats: unknown; _count: { bookingSeats: number; plusOnes: number } }) =>
      bookingSeatCount(b._count.bookingSeats, bookingSections({ status: b.status, seats: b.seats, plusOnes: b._count.plusOnes }))
    // The cancelled booking's own seats: counted as if it were still held.
    const seats = seatsOf({ ...booking, status: 'CONFIRMED' })
    let seatsLeft: number | null = null
    if (booking.event.totalSeats > 0) {
      const holding = await prisma.booking.findMany({
        where: { eventId: booking.event.id, ...holdingBookingWhere(new Date()) },
        select: { status: true, seats: true, _count: { select: { bookingSeats: true, plusOnes: true } } },
      })
      const held = holding.reduce((sum: number, b: Parameters<typeof seatsOf>[0]) => sum + seatsOf(b), 0)
      seatsLeft = Math.max(0, booking.event.totalSeats - held)
    }
    await sendPushToUser(
      booking.event.organiser.userId,
      buildBookingCancelledPush({
        name: personName(booking.user),
        seats,
        eventTitle: booking.event.title,
        dateLabel: formatDate(booking.event.date, 'withWeekday'),
        seatsLeft,
        eventId: booking.event.id,
        // B6 item 8 - say what went back to the buyer (paid bookings only).
        refundAmount: booking.totalAmount > 0 ? (booking.refundAmount ?? 0) : null,
      })
    )
  }, 'booking-cancelled')
}
