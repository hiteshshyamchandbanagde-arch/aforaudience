import { NextResponse, after } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import {
  type AudienceUpiAction,
  audienceUpiPaidExpiresAt,
  audienceUpiState,
  audienceUpiTransition,
  buildUpiOutcomePush,
  buildUpiPaidMarkedPush,
  isAudienceUpiBooking,
  parseUtr,
} from '@/lib/audience-upi'
import { eventEndAt } from '@/lib/pay-at-entry'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { deliverTicket } from '@/lib/ticket-delivery'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { bookingSections } from '@/lib/event-occupancy'
import { bookingSeatCount } from '@/lib/contribution-line'

// GEN-2612-022 - audience "Pay by UPI (you confirm)" steps on one booking.
// Body: { action: 'markPaid', utr }        audience (the booker)
//       { action: 'confirmReceived' }      organiser of the event
//       { action: 'notReceived' }          organiser of the event
// State machine: src/lib/audience-upi.ts (audienceUpiTransition). Each write
// is a guarded updateMany, so a double tap or a race can't apply twice.
// AforAudience never holds the money; this only records who said what.
const ACTIONS: readonly AudienceUpiAction[] = ['markPaid', 'confirmReceived', 'notReceived']

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isFlagOn('AUDIENCE_UPI')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const action = body?.action as AudienceUpiAction
  if (!ACTIONS.includes(action)) return NextResponse.json({ error: 'Invalid action' }, { status: 400 })

  const booking = await prisma.booking.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      status: true,
      seats: true,
      paymentMethod: true,
      expiresAt: true,
      totalAmount: true,
      upiPaidMarkedAt: true,
      upiConfirmedAt: true,
      upiUtr: true,
      user: { select: { displayName: true, name: true } },
      event: {
        select: {
          id: true,
          title: true,
          date: true,
          startTime: true,
          endTime: true,
          paymentMode: true,
          organiser: { select: { userId: true, orgName: true } },
        },
      },
      _count: { select: { bookingSeats: true, plusOnes: true } },
    },
  })
  if (!booking || !isAudienceUpiBooking(booking) || booking.event.paymentMode !== 'UPI_DIRECT') {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  }
  const side = booking.userId === userId ? 'AUDIENCE' : booking.event.organiser?.userId === userId ? 'ORGANISER' : null
  if (!side) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const now = new Date()
  const current = audienceUpiState(booking, now.getTime())
  const t = audienceUpiTransition(current, action, side)
  if (!t.ok) return NextResponse.json({ error: t.error }, { status: t.status })

  const seats = bookingSeatCount(
    booking._count.bookingSeats,
    bookingSections({ status: 'CONFIRMED', seats: booking.seats, plusOnes: booking._count.plusOnes })
  )
  const guard = { id, status: 'PENDING' as const, paymentMethod: 'DIRECT' as const }

  if (action === 'markPaid') {
    const utr = parseUtr(body?.utr)
    if (!utr.ok) return NextResponse.json({ error: utr.error }, { status: 400 })
    const res = await prisma.booking.updateMany({
      where: { ...guard, upiPaidMarkedAt: null, upiConfirmedAt: null, expiresAt: { gt: now } },
      data: { upiPaidMarkedAt: now, upiUtr: utr.value, expiresAt: audienceUpiPaidExpiresAt(eventEndAt(booking.event)) },
    })
    if (res.count !== 1) return NextResponse.json({ error: 'This booking is no longer waiting for payment.' }, { status: 409 })
    const orgUserId = booking.event.organiser?.userId
    if (orgUserId) {
      notifyAfterResponse(async () => {
        await sendPushToUser(
          orgUserId,
          buildUpiPaidMarkedPush({
            name: booking.user?.displayName || booking.user?.name || 'Someone',
            seats,
            amount: booking.totalAmount,
            utr: utr.value,
            eventTitle: booking.event.title,
            eventId: booking.event.id,
          })
        )
      }, 'upi-paid-marked')
    }
    return NextResponse.json({ ok: true, state: 'PAID_MARKED' })
  }

  if (action === 'confirmReceived') {
    const res = await prisma.booking.updateMany({
      where: { ...guard, upiConfirmedAt: null },
      data: { status: 'CONFIRMED', upiConfirmedAt: now, expiresAt: null },
    })
    if (res.count !== 1) return NextResponse.json({ error: 'This booking is no longer waiting for confirmation.' }, { status: 409 })
    await ensureTicketCode(id)
    after(() => deliverTicket(id))
  } else {
    const res = await prisma.booking.updateMany({
      where: { ...guard, upiConfirmedAt: null, upiPaidMarkedAt: { not: null } },
      data: { status: 'CANCELLED', cancelledAt: now, refundAmount: 0 },
    })
    if (res.count !== 1) return NextResponse.json({ error: 'This booking is not waiting for confirmation.' }, { status: 409 })
  }
  notifyAfterResponse(async () => {
    await sendPushToUser(
      booking.userId,
      buildUpiOutcomePush({
        outcome: t.next === 'CONFIRMED' ? 'CONFIRMED' : 'CANCELLED',
        organiserName: booking.event.organiser?.orgName || '',
        eventTitle: booking.event.title,
      })
    )
  }, 'upi-outcome')
  return NextResponse.json({ ok: true, state: t.next })
}

// GET - what the audience needs to pay: amount, organiser UPI ID + name, the
// booking reference for the UPI note, and where the booking is now. Only the
// booker sees it. Works with the flag OFF too (read-only), so a held booking
// never strands its owner without the payee details.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const b = await prisma.booking.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      status: true,
      paymentMethod: true,
      expiresAt: true,
      totalAmount: true,
      upiPaidMarkedAt: true,
      upiConfirmedAt: true,
      upiUtr: true,
      event: { select: { id: true, title: true, paymentMode: true, organiser: { select: { orgName: true, upiId: true } } } },
    },
  })
  if (!b || b.userId !== userId || !isAudienceUpiBooking(b) || b.event.paymentMode !== 'UPI_DIRECT') {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  }
  return NextResponse.json({
    id: b.id,
    ref: `AFA-${b.id.slice(-8).toUpperCase()}`,
    state: audienceUpiState(b),
    amount: b.totalAmount,
    expiresAt: b.expiresAt,
    utr: b.upiUtr,
    event: { id: b.event.id, title: b.event.title },
    organiser: { name: b.event.organiser?.orgName || '', upiId: b.event.organiser?.upiId || '' },
  })
}
