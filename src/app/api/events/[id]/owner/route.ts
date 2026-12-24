import { refundSummary } from '@/lib/organiser-event-view'
import { eventPendingRefunds } from '@/lib/refund-owed.server'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { getPayeeConnection } from '@/lib/artist-online-pay.server'
import { getGaAvailable } from '@/lib/event-occupancy'
import { venueEditLockState } from '@/lib/venue-edit-lock'
import { isFlagOn } from '@/lib/feature-flags'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { bookingPeople } from '@/lib/checkin-counts'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const event = await prisma.event.findUnique({
      where: { id },
      include: {
        venue: true,
        // BUG-2612-006 - displayName for the public name; only what the page shows.
        // B5 - the application card also shows the artist's photo and art form.
        applications: { include: { artist: { include: { user: { select: { name: true, displayName: true, avatar: true } } } } } },
        lineup: { include: { artist: { include: { user: { select: { name: true, displayName: true } } } } } },
        ticketTiers: true,
        panelists: { orderBy: { order: 'asc' } },
        celebrities: { orderBy: { order: 'asc' } },
      },
    })

    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    if (user.role !== 'ADMIN') {
      const organiser = await prisma.organiser.findUnique({ where: { id: event.organiserId } })
      if (!organiser || organiser.userId !== user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    }

    // VenueBooking.eventId is a plain scalar, not a declared Prisma relation,
    // so it has to be looked up separately.
    const venueBooking = event.venueId
      ? await prisma.venueBooking.findFirst({ where: { eventId: event.id }, orderBy: { createdAt: 'desc' } })
      : null

    // Event.totalSeats/availableSeats are only ever kept accurate on the
    // flat/GA booking path - for NUMBERED venues they go stale, and go
    // especially wrong after a venue change (found live 29 Jul: an event
    // switched from a 65-seat venue to a 48-seat venue showed
    // "65 / 48 available" here - the old venue's leftover availableSeats
    // next to the new venue's totalSeats, available > total). Same fix
    // already applied on the public event page (26 Jul, session 33) -
    // recompute live from Seat/BookingSeat for NUMBERED venues instead of
    // trusting these columns.
    let totalSeats = event.totalSeats
    let availableSeats = event.availableSeats
    if (event.venue?.seatingMode === 'NUMBERED' && event.venueId) {
      const now = new Date()
      const [seatTotal, heldCount] = await Promise.all([
        prisma.seat.count({ where: { venueId: event.venueId } }),
        prisma.bookingSeat.count({
          where: {
            booking: {
              eventId: id,
              OR: [
                { status: 'CONFIRMED', doorReleasedAt: null }, // batch 3: released door seats are free
                { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              ],
            },
          },
        }),
      ])
      totalSeats = seatTotal
      availableSeats = Math.max(0, seatTotal - heldCount)
    } else {
      // BUG-2612-009 - GA: live count from bookings (+1s included).
      availableSeats = await getGaAvailable({ id, totalSeats })
    }

    // BUG-2612-054 - the server-side flag rides along so the client page
    // shows "Cancel event" only when FLAG_CANCEL_EVENT=1.
    // B4 (23 Dec) - the venue owner cancelled the confirmed booking: banner + tickets sold.
    const venueLost = await isEventVenueLost(event.id)
    // B5 - each applicant's average audience rating (if any), one grouped query.
    const applicantIds = [...new Set(event.applications.map((a) => a.artistId))]
    const ratingRows = applicantIds.length
      ? await prisma.review.findMany({ where: { performance: { artistId: { in: applicantIds } } }, select: { rating: true, performance: { select: { artistId: true } } }, take: 5000 })
      : []
    const sums = new Map<string, { total: number; n: number }>()
    for (const r of ratingRows) {
      const aid = r.performance?.artistId
      if (!aid) continue
      const cur = sums.get(aid) ?? { total: 0, n: 0 }
      sums.set(aid, { total: cur.total + r.rating, n: cur.n + 1 })
    }
    const applications = event.applications.map((a) => {
      const sum = sums.get(a.artistId)
      return { ...a, artistRating: sum ? { average: Math.round((sum.total / sum.n) * 10) / 10, count: sum.n } : null }
    })
    // B9-11 - bookings and seats both, for "1 booking, 3 seats" (the popup's words).
    const soldRows = venueLost ? await prisma.booking.findMany({ where: { eventId: event.id, status: 'CONFIRMED' }, select: { seats: true } }) : []
    const ticketsSold = soldRows.reduce((n: number, b: { seats: unknown }) => n + bookingPeople(b.seats), 0)
    const bookingsSold = soldRows.length
    // B9-16 - a Buy-in can be paid online into the organiser's connected Razorpay
    // account: the "paid directly to you, not processed by the platform" note is wrong then.
    const payee = isFlagOn('RAZORPAY_CONNECT') ? await getPayeeConnection('ORGANISER', { organiserId: event.organiserId, artistId: '' }) : null
    const buyInOnlineOffered = !!payee && payee.status === 'CONNECTED' && !!payee.publicToken && !!payee.razorpayAccountId
    // B6 item 5 - a cancelled event's page shows what happened to the money.
    const cancellationSummary = event.status === 'CANCELLED'
      ? refundSummary(
          await prisma.booking.findMany({ where: { eventId: id, status: { in: ['CANCELLED', 'REFUNDED'] } }, select: { status: true, totalAmount: true, refundAmount: true } }),
          await eventPendingRefunds(id),
        )
      : null

    // Batch 3 item 1 - the edit form locks date/time/venue when the venue is paid.
    const venueEditLock = venueEditLockState(
      await prisma.venueBooking.findMany({ where: { eventId: event.id }, select: { status: true, directPayStatus: true, cancelledBy: true, confirmedAt: true, onlineRefundStatus: true, onlinePaidAt: true } })
    )
    return NextResponse.json({ ...event, applications, totalSeats, availableSeats, venueBooking, venueEditLock, venueLost, ticketsSold, bookingsSold, buyInOnlineOffered, cancellationSummary, cancelEventEnabled: isFlagOn('CANCEL_EVENT') })
  } catch (err) {
    console.error('Error fetching event:', err)
    return NextResponse.json({ error: 'Failed to fetch event' }, { status: 500 })
  }
}
