import { redirect } from 'next/navigation'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { isFlagOn } from '@/lib/feature-flags'
import prisma from '@/lib/prisma'
import { getLaunchWavesForViewer } from '@/lib/launch-waves.server'
import { getPaidBookingsEnabled } from '@/lib/platform-settings'
import { requestsPaidTickets } from '@/lib/paid-bookings'
import SeatSelectionClientPage from './SeatSelectionClientPage'
import { oauthCheckoutFeeRupees } from '@/lib/razorpay-oauth-payments.server'
import { PAY_AT_ENTRY_MAX_SEATS } from '@/lib/pay-at-entry'
import { OCCUPANCY_BOOKING_SELECT, getGaAvailable, holdingBookingWhere, toOccupancyBooking } from '@/lib/event-occupancy'
import { personSeatsHeld, remainingForPerson } from '@/lib/seat-rule'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { PUBLIC_EVENT_OMIT, PUBLIC_VENUE_SELECT } from '@/lib/public-select'

// GEN-2609-004 (Mobile Redesign Phase 2) - the seat/ticket-tier picker,
// relocated out of EventDetailClientPage.tsx into its own real,
// deep-linkable route (was embedded inline before this phase). Lean
// query - only what the booking panel itself needs, not the full
// lineup/reviews/panelists/celebrities EventDetailPage fetches - see that
// file's own query for the full shape if this one is ever missing a field.
export default async function SeatSelectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const event = await prisma.event.findUnique({
    where: { id },
    // Batch 3 item 6 - public fields only: no note rejection reason or
    // default fees on the event, no rates or owner payment data on the venue.
    omit: PUBLIC_EVENT_OMIT,
    include: { venue: { select: PUBLIC_VENUE_SELECT }, ticketTiers: true },
  })

  if (!event || !['APPROVED', 'COMPLETED'].includes(event.status)) {
    return <SeatSelectionClientPage event={null} />
  }

  // S1a - "paid bookings" switch off: no booking panel (no Pay/Book) for a
  // paid event. Back to the event page, which shows "Booking opens soon".
  // POST /api/bookings refuses these anyway; this keeps a deep link honest.
  // B3 (23 Dec) - venue lost: back to the event page ("Venue change in
  // progress. Ticket sales are paused."); POST /api/bookings refuses anyway.
  if (await isEventVenueLost(id)) redirect(`/events/${id}`)
  // D1 - PAY_AT_ENTRY is never blocked by the switch.
  // GEN-2612-022 - UPI_DIRECT: only the AUDIENCE_UPI flag pauses it.
  if (event.paymentMode === 'UPI_DIRECT' && !isFlagOn('AUDIENCE_UPI')) redirect(`/events/${id}`)
  // R2 / GEN-2612-014 - flag RAZORPAY_CONNECT + connected organiser: paid
  // into the organiser's own account, so the paid switch doesn't pause it.
  const oauthFeeRupees = await oauthCheckoutFeeRupees(event)
  if (oauthFeeRupees === null && event.paymentMode !== 'PAY_AT_ENTRY' && event.paymentMode !== 'UPI_DIRECT' && requestsPaidTickets({ isFree: event.isFree, ticketPrice: event.ticketPrice, ticketTiers: event.ticketTiers }) && !(await getPaidBookingsEnabled())) {
    redirect(`/events/${id}`)
  }

  // S1b-b2 - launch wave W3 (tickets) closed: no booking panel for any
  // event (admin bypasses). Back to the event page, which shows "Tickets
  // open soon"; POST /api/bookings refuses anyway.
  if (!(await getLaunchWavesForViewer()).W3) {
    redirect(`/events/${id}`)
  }

  // Same NUMBERED-venue live-occupancy correction as EventDetailPage
  // (Event.totalSeats/availableSeats are only kept accurate on the
  // GA/flat booking path - see that file's own comment for the full
  // "Jaipur Mic Gala 100" bug history this fixes).
  let displayTotalSeats = event.totalSeats
  let displayAvailableSeats = event.availableSeats
  if (event.venue?.seatingMode === 'NUMBERED') {
    const now = new Date()
    const [seatTotal, heldCount] = await Promise.all([
      prisma.seat.count({ where: { venueId: event.venueId! } }),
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
    displayTotalSeats = seatTotal
    displayAvailableSeats = Math.max(0, seatTotal - heldCount)
  } else {
    // BUG-2612-009 - GA: live count from bookings (+1s included), not the
    // never-decremented Event.availableSeats column.
    displayAvailableSeats = await getGaAvailable({ id, totalSeats: event.totalSeats })
  }

  // D1 - pay at entry is capped at 4 seats per booking (server-enforced).
  const maxSeatsPerBooking =
    event.paymentMode === 'PAY_AT_ENTRY'
      ? Math.min(event.maxSeatsPerBooking, PAY_AT_ENTRY_MAX_SEATS)
      : event.maxSeatsPerBooking

  // BUG-2612-010 - the cap is per person per event: what this viewer
  // already holds (incl. a +1 pledge = their own seat) comes off it.
  const viewerId = ((await getServerSession(authOptions))?.user as { id?: string } | undefined)?.id
  let seatsHeldByMe = 0
  if (viewerId) {
    const now = new Date()
    const mine = await prisma.booking.findMany({
      where: { eventId: id, userId: viewerId, ...holdingBookingWhere(now) },
      select: { ...OCCUPANCY_BOOKING_SELECT, id: true, userId: true },
    })
    seatsHeldByMe = personSeatsHeld(
      viewerId,
      mine.map((r) => ({ ...toOccupancyBooking(r), id: r.id, userId: r.userId })),
      [],
      now
    )
  }

  const eventForClient = {
    ...event,
    totalSeats: displayTotalSeats,
    availableSeats: displayAvailableSeats,
    maxSeatsPerBooking,
    seatsHeldByMe,
    remainingForMe: remainingForPerson({ maxSeatsPerBooking }, seatsHeldByMe),
    oauthFeeRupees,
  }

  return <SeatSelectionClientPage event={JSON.parse(JSON.stringify(eventForClient))} />
}

// Same reasoning as events/[id]/page.tsx - seat availability must never be
// served from a frozen build-time snapshot.
export const dynamic = 'force-dynamic'
