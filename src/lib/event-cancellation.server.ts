// BUG-2612-054 - loads the rows the pure helpers in event-cancellation.ts
// need. Server only (prisma).
import prisma from '@/lib/prisma'
import {
  unpublishBlockers,
  type ApplicationRow,
  type BookingRow,
  type UnpublishBlockers,
  type VenueBookingRow,
} from '@/lib/event-cancellation'

type Db = Pick<typeof prisma, 'booking' | 'venueBooking' | 'application'>

export async function loadCommitmentRows(
  eventId: string,
  db: Db = prisma,
): Promise<{ bookings: BookingRow[]; venueBookings: VenueBookingRow[]; applications: ApplicationRow[] }> {
  const [bookings, venueBookings, applications] = await Promise.all([
    db.booking.findMany({
      where: { eventId, status: { in: ['PENDING', 'CONFIRMED'] } },
      select: { id: true, userId: true, status: true, paymentMethod: true, totalAmount: true, expiresAt: true },
    }),
    db.venueBooking.findMany({
      where: { eventId, status: { in: ['PENDING', 'CONFIRMED'] } },
      select: {
        id: true, status: true, directPayStatus: true, paidMarkedAt: true, confirmedAt: true, amount: true,
        venue: { select: { name: true, owner: { select: { userId: true } } } },
      },
    }),
    db.application.findMany({
      where: { eventId, status: { in: ['APPROVED', 'PENDING', 'WAITLISTED'] } },
      select: { id: true, status: true, artist: { select: { userId: true } } },
    }),
  ])
  return {
    bookings,
    venueBookings: venueBookings.map(({ venue, ...vb }) => ({ ...vb, ownerUserId: venue.owner.userId, venueName: venue.name })),
    applications: applications.map(({ artist, ...a }) => ({ ...a, artistUserId: artist.userId })),
  }
}

export async function loadUnpublishBlockers(eventId: string): Promise<UnpublishBlockers> {
  return unpublishBlockers(await loadCommitmentRows(eventId))
}
