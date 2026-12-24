import { CHECKIN_NOT_OPEN, checkInOpen } from '@/lib/checkin-window'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { ensureFollowing } from '@/lib/follow'
import { guestDoorDecision } from '@/lib/guest-seat'
import { bookingPeople } from '@/lib/checkin-counts'
import { entryPayStep, PAYMENT_DUE } from '@/lib/door-entry-payment'
import { doorPayment } from '@/lib/door-banner'

// POST /api/events/[id]/checkin/companion
// body: { companionTagId }
//
// Companion Tagging Phase 2 (reputation epic §7, step 6) - checks in one
// ACCEPTED companion individually, separate from the booking-level scan
// in /api/events/[id]/checkin (EPIC N, unchanged). Same
// Organiser-of-event-or-Admin auth guard as that route.
//
// Only ACCEPTED tags can be checked in - a PENDING or DECLINED tag was
// never confirmed by the tagged person, so there's nothing legitimate to
// verify attendance against.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: eventId } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const event = await prisma.event.findUnique({ where: { id: eventId } })
    if (!event) {
      return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    }

    if (user.role !== 'ADMIN') {
      const organiser = await prisma.organiser.findUnique({ where: { id: event.organiserId } })
      if (!organiser || organiser.userId !== user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    }

    // B6 item 9 - the door opens on the show day (event time zone).
    if (!checkInOpen(event.date)) {
      return NextResponse.json({ ok: false, reason: CHECKIN_NOT_OPEN, message: 'Check-in opens on the day of the show.' }, { status: 409 })
    }

    const body = await req.json().catch(() => ({}))
    const companionTagId = typeof body?.companionTagId === 'string' ? body.companionTagId : ''
    // B7 FIX-1 - "Paid, let in" repeats the call with entryPaid: true.
    const confirmPaid = body?.entryPaid === true
    const now = new Date()
    if (!companionTagId) {
      return NextResponse.json({ ok: false, reason: 'EMPTY', message: 'companionTagId is required.' }, { status: 400 })
    }

    const tag = await prisma.companionTag.findUnique({
      where: { id: companionTagId },
      include: { booking: true, taggedUser: { select: { name: true, displayName: true } } },
    })

    if (!tag) {
      return NextResponse.json({ ok: false, reason: 'NOT_FOUND', message: 'No companion tag matches this id.' }, { status: 404 })
    }
    if (tag.booking.eventId !== eventId) {
      return NextResponse.json({ ok: false, reason: 'WRONG_EVENT', message: 'This tag is for a different event.' }, { status: 409 })
    }
    if (tag.status !== 'ACCEPTED') {
      return NextResponse.json({
        ok: false,
        reason: 'NOT_ACCEPTED',
        message: `This companion hasn't confirmed the tag yet (status: ${tag.status}).`,
      }, { status: 409 })
    }
    // B3 C3 (23 Dec) - same door rule as the guest QR: each named guest
    // once, never more people than seats, decided under the booking row lock.
    const attendeeName = tag.taggedUser.displayName || tag.taggedUser.name
    const res = await prisma.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${tag.bookingId} FOR UPDATE`
      const b = await tx.booking.findUnique({ where: { id: tag.bookingId }, select: { status: true, seats: true, checkedInAt: true } })
      const t = await tx.companionTag.findUnique({ where: { id: companionTagId }, select: { checkedInAt: true } })
      const guestsIn = await tx.companionTag.count({ where: { bookingId: tag.bookingId, status: 'ACCEPTED', checkedInAt: { not: null } } })
      const acceptedGuests = await tx.companionTag.count({ where: { bookingId: tag.bookingId, status: 'ACCEPTED' } })
      const d = guestDoorDecision({ bookingStatus: b.status, seats: bookingPeople(b.seats), bookingCheckedInAt: b.checkedInAt, guestsIn, acceptedGuests, guestCheckedInAt: t.checkedInAt })
      if (!d.ok) return { d, updated: null, step: null }
      // B7 FIX-1 (Hitesh, 23 Dec) - after the refusals, under the same lock:
      // the first person in on a pay-at-entry booking pays for all seats.
      const pay = await tx.booking.findUnique({ where: { id: tag.bookingId }, select: { paymentMethod: true, totalAmount: true, entryPaidAt: true, checkedInAt: true } })
      const inTags = await tx.companionTag.findMany({ where: { bookingId: tag.bookingId, status: 'ACCEPTED', checkedInAt: { not: null } }, select: { checkedInAt: true } })
      const step = entryPayStep(pay, { guestsIn: inTags.length, guestInTimes: inTags.map((x: { checkedInAt: Date }) => x.checkedInAt), confirmPaid })
      if (step.kind === 'due') return { d, updated: null, step }
      if (step.kind === 'record') {
        await tx.booking.update({ where: { id: tag.bookingId }, data: { entryPaidAt: now, entryPaidByUserId: user.id } })
      }
      const updated = await tx.companionTag.update({
        where: { id: companionTagId },
        data: { checkedInAt: now, checkedInByUserId: user.id },
      })
      return { d, updated, step }
    })
    if (res.d.ok && res.step?.kind === 'due') {
      const seats = bookingPeople(tag.booking.seats)
      return NextResponse.json({ ok: false, reason: PAYMENT_DUE, amount: res.step.amount, seatCount: seats, attendeeName, message: `Collect ₹${Math.round(res.step.amount).toLocaleString('en-IN')} for all ${seats} seats.` }, { status: 409 })
    }
    if (!res.d.ok) {
      return NextResponse.json({
        ok: false,
        reason: res.d.reason,
        message: res.d.message,
        attendeeName,
        checkedInAt: res.d.at ?? null,
      }, { status: 409 })
    }
    const updated = res.updated!

    // s60-auto-follow-organiser-on-attendance: a checked-in companion is a
    // genuine attendee too, not just the booker - same silent nudge.
    ensureFollowing(tag.taggedUserId, 'ORGANISER', event.organiserId).catch((err) =>
      console.error('[checkin/companion] ensureFollowing nudge failed', err)
    )

    return NextResponse.json({
      ok: true,
      attendeeName: tag.taggedUser.displayName || tag.taggedUser.name,
      payment: doorPayment(res.step ?? { kind: 'none' }, now),
      checkedInAt: updated.checkedInAt,
    })
  } catch (err) {
    console.error('Error checking in companion:', err)
    return NextResponse.json({ ok: false, reason: 'ERROR', message: 'Check-in failed.' }, { status: 500 })
  }
}
