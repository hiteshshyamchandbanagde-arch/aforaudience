import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { expireDirectPayBookings } from '@/lib/venue-direct-pay.server'
import { publicName } from '@/lib/public-name'
import { isFlagOn } from '@/lib/feature-flags'
import { isPaidOnline, payOnlineDecision } from '@/lib/venue-online-pay'
import { getOwnerConnections } from '@/lib/venue-online-pay.server'
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { onlineRefundCardLine, refundBlocksPaySteps } from '@/lib/venue-slot'
import { bookingPeople } from '@/lib/checkin-counts'

/**
 * D2 - the caller's direct-payment venue bookings, both sides:
 *   asOrganiser: bookings they need to pay (with the payee block: owner
 *                name, UPI ID, amount)
 *   asOwner:     bookings on their venues waiting on / showing payment
 * Expired waiting steps are expired lazily first, so nobody sees a stale
 * "awaiting payment".
 */
export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    const userId = (session?.user as { id?: string } | undefined)?.id
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const [organiser, owner] = await Promise.all([
      prisma.organiser.findUnique({ where: { userId }, select: { id: true } }),
      prisma.venueOwner.findUnique({ where: { userId }, select: { id: true } }),
    ])
    if (!organiser && !owner) return NextResponse.json({ asOrganiser: [], asOwner: [] })

    const scopes = [
      ...(organiser ? [{ organiserId: organiser.id }] : []),
      ...(owner ? [{ venue: { ownerId: owner.id } }] : []),
    ]
    await expireDirectPayBookings({ OR: scopes })

    const select = {
      id: true,
      status: true,
      amount: true,
      fromDate: true,
      toDate: true,
      eventId: true,
      paymentMethod: true,
      directPayStatus: true,
      paidMarkedAt: true,
      payerReference: true,
      confirmedAt: true,
      expiresAt: true,
      directRefundStatus: true,
      cancelledBy: true,
      cancelledAt: true,
      refundReceivedAt: true,
      onlinePaidAt: true,
      onlinePaymentId: true,
      onlineRefundStatus: true,
      onlineRefundOwedPaise: true,
      onlineRefundedPaise: true,
      onlineRefundReason: true,
      venueId: true,
      platformFeeAmount: true,
      createdAt: true,
      venue: {
        select: {
          id: true,
          name: true,
          city: true,
          ownerId: true,
          owner: { select: { upiId: true, upiQrUrl: true, user: { select: { name: true, displayName: true } } } },
        },
      },
      organiser: { select: { orgName: true } },
    } as const

    const [asOrganiser, asOwner] = await Promise.all([
      organiser
        ? prisma.venueBooking.findMany({
            where: { organiserId: organiser.id, directPayStatus: { not: null } },
            select,
            orderBy: { createdAt: 'desc' },
            take: 50,
          })
        : [],
      owner
        ? prisma.venueBooking.findMany({
            where: { venue: { ownerId: owner.id }, directPayStatus: { not: null } },
            select,
            orderBy: { createdAt: 'desc' },
            take: 50,
          })
        : [],
    ])

    // R3 / GEN-2612-024 - "Pay online ₹X" only with FLAG_RAZORPAY_CONNECT ON
    // and the owner CONNECTED (one query for all owners). Flag OFF -> every
    // item has payOnline null and paidOnline false: cards render as before.
    const flagOn = isFlagOn('RAZORPAY_CONNECT')
    const conns = flagOn ? await getOwnerConnections(asOrganiser.map((b) => b.venue.ownerId)) : new Map()
    // B1 (23 Dec) - a waiting booking whose slot another CONFIRMED booking now
    // holds offers no pay step (slotTaken), and neither does one whose online
    // payment is being refunded (refundLine replaces "awaiting payment").
    // VenueBooking has no event relation: load the events by id once.
    const evIds = [...new Set([...asOrganiser, ...asOwner].map((b) => b.eventId).filter((x): x is string => Boolean(x)))]
    const events = evIds.length
      ? await prisma.event.findMany({ where: { id: { in: evIds } }, select: { id: true, title: true, date: true, startTime: true, endTime: true, autoCancelledAt: true } })
      : []
    const evById = new Map(events.map((e) => [e.id, e]))
    const waiting = [...asOrganiser, ...asOwner].filter((b) => b.directPayStatus === 'AWAITING_PAYMENT' || b.directPayStatus === 'PAID_MARKED')
    const taken = new Set<string>()
    for (const b of waiting) {
      if (taken.has(b.id)) continue
      if (await findVenueSlotConflict({ id: b.id, venueId: b.venueId, fromDate: b.fromDate, toDate: b.toDate, event: b.eventId ? evById.get(b.eventId) ?? null : null })) taken.add(b.id)
    }
    // Part C (23 Dec) - tickets sold per event, for the cancel popup of a confirmed booking.
    const confirmedEvIds = [...new Set([...asOrganiser, ...asOwner].filter((b) => b.status === 'CONFIRMED' && b.eventId).map((b) => b.eventId as string))]
    const soldRows = confirmedEvIds.length
      ? await prisma.booking.findMany({ where: { eventId: { in: confirmedEvIds }, status: 'CONFIRMED' }, select: { eventId: true, seats: true } })
      : []
    const soldByEvent = new Map<string, number>()
    for (const r of soldRows) soldByEvent.set(r.eventId, (soldByEvent.get(r.eventId) ?? 0) + bookingPeople(r.seats))
    const shape = (b: (typeof asOwner)[number], forOrganiser: boolean) => ({
      ...b,
      onlinePaymentId: undefined,
      paidOnline: isPaidOnline(b),
      slotTaken: taken.has(b.id),
      ticketsSold: b.eventId ? soldByEvent.get(b.eventId) ?? 0 : 0,
      // Batch 4 A2 item 4 - autoCancelledAt: the card says "Cancelled automatically".
      event: b.eventId && evById.get(b.eventId) ? { title: evById.get(b.eventId)!.title, autoCancelledAt: evById.get(b.eventId)!.autoCancelledAt } : null,
      refundLine: onlineRefundCardLine(b),
      payOnline: (() => {
        if (!forOrganiser || !flagOn) return null
        if (taken.has(b.id) || refundBlocksPaySteps(b)) return null
        const d = payOnlineDecision({ flagOn, connection: conns.get(b.venue.ownerId) ?? null, booking: b })
        return d.ok ? { amountPaise: d.amountPaise } : null
      })(),
      payee: {
        name: publicName(b.venue.owner.user, b.venue.name),
        venueName: b.venue.name,
        upiId: b.venue.owner.upiId,
        upiQrUrl: b.venue.owner.upiQrUrl,
      },
    })
    return NextResponse.json({ asOrganiser: asOrganiser.map((b) => shape(b, true)), asOwner: asOwner.map((b) => shape(b, false)) })
  } catch (err) {
    console.error('Error listing direct-pay venue bookings:', err)
    return NextResponse.json({ error: 'Failed to load bookings' }, { status: 500 })
  }
}
