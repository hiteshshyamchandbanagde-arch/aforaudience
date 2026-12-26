import type { Metadata } from 'next'
import { eventAutoCancelled } from '@/lib/event-cancellation'
import { isFlagOn } from '@/lib/feature-flags'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { PUBLIC_LINEUP_WHERE, publicLineup } from '@/lib/public-lineup'
import { PUBLIC_ARTIST_SELECT, PUBLIC_EVENT_OMIT, PUBLIC_LINEUP_SELECT, PUBLIC_ORGANISER_SELECT, PUBLIC_VENUE_SELECT, toPublicLineupRow } from '@/lib/public-select'
import EventDetailClientPage from './EventDetailClientPage'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { publicVenueOrNull } from '@/lib/venue-lost'
import { computeHypeScore } from '@/lib/hype-score'
import { getLaunchWavesForViewer } from '@/lib/launch-waves.server'
import { bookingSoonState } from '@/lib/launch-waves-ui'
import { getPaidBookingsEnabled } from '@/lib/platform-settings'
import { requestsPaidTickets } from '@/lib/paid-bookings'
import { oauthCheckoutFeeRupees } from '@/lib/razorpay-oauth-payments.server'
import { getGaAvailable } from '@/lib/event-occupancy'
import { eventStartInstant } from '@/lib/refund-policy'

// GEN-2608-027 / FIX-1 (24 Dec 2026) - the shared India-time eventStartInstant
// (lib/refund-policy), the same one the server-side gates use.

// BUG-2609-076: the tab reads "<event title> · AforAudience" (root
// layout's title template); an unknown id keeps the site default.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const event = await prisma.event.findUnique({ where: { id }, select: { title: true } })
  return event ? { title: event.title } : {}
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const event = await prisma.event.findUnique({
    where: { id },
    omit: PUBLIC_EVENT_OMIT,
    include: {
      venue: { select: PUBLIC_VENUE_SELECT },
      organiser: { select: PUBLIC_ORGANISER_SELECT },
      lineup: {
        where: PUBLIC_LINEUP_WHERE,
        select: {
          ...PUBLIC_LINEUP_SELECT,
          artist: { select: PUBLIC_ARTIST_SELECT },
          reviews: {
            select: {
              id: true,
              rating: true,
              comment: true,
              createdAt: true,
              user: { select: { name: true, displayName: true } },
              reply: { select: { id: true, text: true, createdAt: true, author: { select: { name: true, displayName: true } } } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { slot: 'asc' },
      },
      ticketTiers: true,
      // Accept-to-Appear (§8, session 57) - only ACCEPTED entries are ever
      // fetched for the public page at all; PENDING/DECLINED simply don't
      // exist as far as this query is concerned. `user` joined so display
      // reads the account's own current displayName/avatar, not whatever
      // organiser-typed `name` sits on the row from invite time.
      panelists: {
        where: { status: 'ACCEPTED' },
        orderBy: { order: 'asc' },
        include: { user: { select: { name: true, displayName: true, avatar: true } } },
      },
      celebrities: {
        where: { status: 'ACCEPTED' },
        orderBy: { order: 'asc' },
        include: { user: { select: { name: true, displayName: true, avatar: true } } },
      },
    },
  })

  // Public page must stay reachable for events that have wrapped up too
  // (Event.status can be COMPLETED), not just APPROVED - otherwise the
  // page 404s the moment an event is over, which would also hide the
  // Hype Score badge/reviews it's specifically meant to surface.
  // DRAFT / PENDING_APPROVAL / CANCELLED remain excluded.
  // BUG-2612-054 - an organiser-cancelled event says so instead of "not found".
  if (event && event.status === 'CANCELLED') {
    // Batch 4 A2 item 4 - an automatic cancel (no venue confirmed in time) says so.
    return <EventDetailClientPage event={null} canReview={false} cancelled={{ title: event.title, date: event.date.toISOString(), auto: eventAutoCancelled(event) }} />
  }
  if (!event || !['APPROVED', 'COMPLETED'].includes(event.status)) {
    return <EventDetailClientPage event={null} canReview={false} />
  }

  // Accept-to-Appear (§8) - public display always reads the linked
  // account's own name/photo, never the organiser-typed draft label from
  // invite time (see docs/artist-reputation-system-design.md §8).
  type PanelistRow = { id: string; name: string; bio: string | null; photoUrl: string | null; user: { name: string; displayName: string | null; avatar: string | null } | null }
  type CelebrityRow = { id: string; name: string; photoUrl: string | null; user: { name: string; displayName: string | null; avatar: string | null } | null }

  const panelistsForClient = (event.panelists as PanelistRow[]).map((p) => ({
    id: p.id,
    name: p.user?.displayName || p.user?.name || p.name,
    bio: p.bio,
    photoUrl: p.user?.avatar || p.photoUrl,
  }))
  const celebritiesForClient = (event.celebrities as CelebrityRow[]).map((c) => ({
    id: c.id,
    name: c.user?.displayName || c.user?.name || c.name,
    photoUrl: c.user?.avatar || c.photoUrl,
  }))

  // `Event.totalSeats`/`Event.availableSeats` are only ever kept accurate
  // on the flat/GA booking path (POST /api/bookings decrements/derives
  // from that field there). For NUMBERED venues, occupancy is tracked
  // per-seat via BookingSeat and was never wired back onto these Event
  // columns — confirmed live (26 Jul, session 33) on "Jaipur Mic Gala
  // 100": 3 CONFIRMED bookings holding 11 real seats, yet
  // Event.availableSeats still read 341/341. The booking route itself
  // is fine (it computes occupancy live inside its transaction) — this
  // was purely a stale-display bug on the audience-facing seat count
  // and Filling Fast/Sold Out badge. Compute the real numbers here for
  // NUMBERED venues, same "held = CONFIRMED or unexpired PENDING" rule
  // already proven correct in src/app/api/bookings/route.ts, instead of
  // touching the shared getAvailabilityStatus()/badge component.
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
  // Hype Score - per-performance, live-computed from the same reviews
  // already fetched above (no extra query). Null when not yet eligible;
  // the client only renders the badge when it gets a number. Shared logic
  // now lives in src/lib/hype-score.ts (session 56) - also reused by the
  // admin artist roster.
  const lineupWithHype = publicLineup(event.lineup).map(toPublicLineupRow).map((p) => ({ ...p, hypeScore: computeHypeScore(event, p.reviews) }))
  // B3 (23 Dec) - the confirmed venue was cancelled: no Select tickets, and
  // never the cancelled venue's name or address.
  const venueLost = await isEventVenueLost(id)
  const eventForClient = {
    ...event,
    venue: publicVenueOrNull(event.venue, venueLost),
    lineup: lineupWithHype,
    totalSeats: displayTotalSeats,
    availableSeats: displayAvailableSeats,
    panelists: panelistsForClient,
    celebrities: celebritiesForClient,
  }

  // Client-side half of the review-eligibility gate (server-side half —
  // POST /api/reviews rejecting non-checked-in users — has been in place
  // since the nineteenth amendment). Computed here rather than fetched
  // client-side since this page is already force-dynamic (per-request).
  // Anonymous viewers always get canReview: false, which is correct —
  // we can't verify a check-in without a session, and if they sign in
  // and are actually checked in, reloading the page picks it up.
  const session = await getServerSession(authOptions)
  let canReview = false
  if (session?.user) {
    const checkedInBooking = await prisma.booking.findFirst({
      where: {
        userId: (session.user as any).id,
        eventId: id,
        status: 'CONFIRMED',
        checkedInAt: { not: null },
      },
      select: { id: true },
    })
    // GEN-2608-027 - checked-in alone isn't sufficient: an organiser can
    // scan a booking in ahead of the actual show, which previously let
    // the button render for an event that hadn't happened yet. Real
    // enforcement lives in POST /api/reviews; this just keeps the UI
    // consistent with it instead of showing a button the API will 403.
    canReview = !!checkedInBooking && eventStartInstant(event.date, event.startTime).getTime() <= Date.now()
  }

  // S1a - "paid bookings" master switch: while it is off, a paid event
  // shows "Booking opens soon" instead of the booking button. The server
  // routes refuse paid bookings regardless; this is the UI side.
  // D1 - a PAY_AT_ENTRY event moves no money through AFA, so it is
  // never paused by the switch.
  // GEN-2612-022 - UPI_DIRECT moves no money through AFA either: paused
  // only while the AUDIENCE_UPI flag is OFF, never by the paid switch.
  const bookingPaused =
    event.paymentMode === 'UPI_DIRECT'
      ? !isFlagOn('AUDIENCE_UPI')
      : event.paymentMode !== 'PAY_AT_ENTRY' &&
        requestsPaidTickets({ isFree: event.isFree, ticketPrice: event.ticketPrice, ticketTiers: event.ticketTiers }) &&
        !(await getPaidBookingsEnabled()) &&
        // R2 / GEN-2612-014 - not paused when paid into the organiser's connected account.
        (await oauthCheckoutFeeRupees(event)) === null

  // S1b-b2 - launch wave W3 (tickets) closed: "Tickets open soon" for every
  // event (free and pay-at-entry too), and it wins over the paid switch.
  // ADMIN sees it open (bypass). POST /api/bookings refuses regardless.
  const { W3 } = await getLaunchWavesForViewer()
  const bookingSoon = venueLost ? 'VENUE' as const : bookingSoonState({ w3Open: W3, paidPaused: bookingPaused })

  return <EventDetailClientPage event={JSON.parse(JSON.stringify(eventForClient))} canReview={canReview} bookingSoon={bookingSoon} />
}

// Same reasoning as venues/page.tsx - no dynamic API is used here otherwise,
// so force per-request rendering instead of a frozen build-time snapshot.
export const dynamic = 'force-dynamic'
