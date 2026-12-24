import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { formatSeatLabels } from '@/lib/seat-labels'
import { bookingTierNames } from '@/lib/booking-tiers'
import { bookingSections } from '@/lib/event-occupancy'
import { venueLostEventIds } from '@/lib/venue-lost.server'
import { holderRefundOffer, venueChangeRefundAmount, type VenueChangeRow } from '@/lib/venue-change-refund'
import { eventStartInstant } from '@/lib/refund-policy'
import { bookingUsedAtDoor } from '@/lib/door-entry-payment'
import { ticketDoorRelease } from '@/lib/door-release'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const bookings = await prisma.booking.findMany({
    where: { userId: user.id },
    include: {
      // GEN-2612-022 - organiser name for "Waiting for {organiser} to confirm".
      event: { include: { venue: true, organiser: { select: { orgName: true } } } },
      bookingSeats: { include: { seat: true } },
      _count: { select: { plusOnes: true } },
      // R2 fix (22 Dec) - owed OAuth refund state for "Refund of ₹X pending".
      payment: { select: { refundStatus: true, refundOwedPaise: true, refundedPaise: true } },
      // Session 65 (Hitesh feedback) - surfaces who's tagged on each
      // booking + their response status directly on My Tickets, not just
      // buried in the checkout flow. Same PENDING/ACCEPTED/DECLINED
      // status shape and "(pending)/(confirmed)/(declined)" labels
      // already used at checkout (src/app/checkout/[bookingId]/page.tsx)
      // for consistency.
      companionTags: {
        select: {
          id: true,
          status: true,
          // Batch 2 - a guest already in: usedAtDoor below (stripped after).
          checkedInAt: true,
          taggedUser: { select: { id: true, name: true, displayName: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  })

  // Feedback cmrxnrzfr - real seat numbers (Numbered venues) were never
  // surfaced anywhere, only the section+quantity summary. bookingSeats is
  // an internal join detail, not meant for the client response shape -
  // strip it back off after deriving seatLabels from it.
  // BUG-2610-003 - tierNames: a numbered-seat booking stores `seats: {}`,
  // so its tier comes from the booked seats' tierLabel (read time only).
  type BookedSeat = { seat: { level: string; row: string; number: string; tierLabel: string } }
  // BUG-2612-009 - a +1 comp booking stored before the fix has seats {}:
  // bookingSections reads it as General · 1, so the stub shows a tier/qty.
  type RefundInfo = { refundStatus: string | null; refundOwedPaise: number | null; refundedPaise: number | null } | null
  const shaped = bookings.map(({ bookingSeats, _count, payment, ...b }: { bookingSeats: BookedSeat[]; _count: { plusOnes: number }; payment: RefundInfo } & Record<string, unknown>) => ({
    ...b,
    refundInfo: payment && payment.refundStatus ? payment : null,
    seats: bookingSections({ status: String(b.status), seats: b.seats, plusOnes: _count.plusOnes }),
    seatLabels: formatSeatLabels(bookingSeats.map((bs: BookedSeat) => bs.seat)),
    tierNames: bookingTierNames(bookingSections({ status: String(b.status), seats: b.seats, plusOnes: _count.plusOnes }), bookingSeats.map((bs: BookedSeat) => bs.seat)),
  }))

  // B5 (23 Dec) - the event lost its confirmed venue: the ticket card says
  // "Venue change in progress" instead of the cancelled venue's address.
  const lost = await venueLostEventIds(shaped.map((b: Record<string, unknown>) => String(b.eventId)))
  const lostOut = shaped.map((b: Record<string, unknown>) => (lost.has(String(b.eventId)) ? { ...b, event: { ...(b.event as Record<string, unknown>), venue: null, venueLost: true } } : b))

  // B4 (23 Dec) - venue lost or moved: "Keep my ticket" / "Get a full
  // refund (₹X)" on the card. One query for every confirmed booking's event.
  const now = new Date()
  const confirmedEventIds = [...new Set(bookings.filter((b: { status: string }) => b.status === 'CONFIRMED').map((b: { eventId: string }) => b.eventId))]
  const vbRows: (VenueChangeRow & { eventId: string | null })[] = confirmedEventIds.length > 0
    ? await prisma.venueBooking.findMany({ where: { eventId: { in: confirmedEventIds } }, select: { eventId: true, status: true, confirmedAt: true, venueId: true } })
    : []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- shaped Prisma row
  const out = lostOut.map((b: Record<string, any>) => {
    // Batch 2 (24 Dec) - used at the door (paid there, buyer or a guest in):
    // no Cancel, no refund offer; PATCH /api/bookings/[id] refuses both.
    const usedAtDoor = bookingUsedAtDoor(b as Parameters<typeof bookingUsedAtDoor>[0])
    // Batch 3 item 2 - "Reach the door and pay by 6:30 pm..." (null when it does not apply).
    const doorRelease = ticketDoorRelease(b as Parameters<typeof ticketDoorRelease>[0], b.event, usedAtDoor)
    b = { ...b, usedAtDoor, doorRelease, companionTags: (b.companionTags ?? []).map(({ checkedInAt: _in, ...t }: Record<string, unknown>) => t) }
    if (b.status !== 'CONFIRMED' || usedAtDoor) return b
    // B4 part 2 - a venue change, else a date / time / city change.
    const offer = holderRefundOffer({
      booking: b as { status: string; createdAt: Date; checkedInAt?: Date | null; agreedStartAt?: Date | null; agreedCity?: string | null },
      event: b.event,
      venueBookings: vbRows.filter((r) => r.eventId === b.eventId),
      now,
    })
    const amount = venueChangeRefundAmount(b as { totalAmount: number; paymentMethod?: string | null })
    return offer.open ? { ...b, venueChangeRefund: { kind: offer.kind, amount, ...(offer.kind === 'schedule_changed' ? { until: offer.until } : {}) } } : b
  })

  return NextResponse.json(out)
}
