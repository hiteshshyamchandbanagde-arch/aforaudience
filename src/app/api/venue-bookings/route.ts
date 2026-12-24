import { backfillAgreedSchedule, eventSchedule, notifyScheduleChange, planScheduleChange, type ScheduleChangePlan } from '@/lib/schedule-change.server'
import { scheduleChangeKind, scheduleChangedAtData, scheduleRefundGate } from '@/lib/venue-change-refund'
import { formatINR } from '@/lib/money-display'
import { notifyAfterResponse } from '@/lib/push'
import { NextResponse } from 'next/server'
import { needsPhoneVerification } from '@/lib/phone-gate'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { SLOT_TAKEN_MESSAGE } from '@/lib/venue-slot'
import { parseAmount } from '@/lib/money-validation'
import { getPlatformSettings, launchWaveBlock } from '@/lib/platform-settings'
import { DIRECT_BOOKINGS_WAVE, isPaidVenueBooking } from '@/lib/launch-waves'

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
    if (!user || user.role !== 'ORGANISER') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // SMS OTP toggle (17 Nov) - waived while smsOtpEnabled is off.
    if (needsPhoneVerification(user, await getPlatformSettings())) {
      return NextResponse.json(
        { error: 'Verify your phone number before booking a venue.', reason: 'PHONE_NOT_VERIFIED' },
        { status: 403 }
      )
    }

    const organiser = await prisma.organiser.findUnique({ where: { userId: user.id } })
    if (!organiser) {
      return NextResponse.json({ error: 'Organiser profile not found' }, { status: 404 })
    }
    if (!organiser.isApproved) {
      return NextResponse.json({ error: 'Your Organiser account is still pending approval' }, { status: 403 })
    }

    const body = await req.json()
    const { venueId, eventId, fromDate, toDate, amount } = body

    // S1b-a - direct B2B bookings gate (W2 since 30 Nov; was W4): a venue booking with an amount
    // above 0 is refused while W2 is closed.
    const w4 = isPaidVenueBooking(amount) ? await launchWaveBlock(DIRECT_BOOKINGS_WAVE, user.role) : null
    if (w4) return NextResponse.json(w4.body, { status: w4.status })

    if (!venueId || !eventId || !fromDate || !toDate) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const event = await prisma.event.findUnique({ where: { id: eventId } })
    if (!event || event.organiserId !== organiser.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const venue = await prisma.venue.findUnique({ where: { id: venueId } })
    if (!venue || !venue.isApproved) {
      return NextResponse.json({ error: 'Venue not available' }, { status: 400 })
    }

    // Validation-gap cluster fix (design.md §9.2, 26 Jul) - this route had
    // no amount validation at all (not even a >0 check), the same family
    // of gap as the counter-offer route that produced the 3.33e90
    // corrupted record.
    const amountCheck = parseAmount(amount, { label: 'Offer Amount', allowZero: true })
    if (!amountCheck.ok) {
      return NextResponse.json({ error: amountCheck.error }, { status: 400 })
    }

    // B1 (23 Dec) - at request time: "This slot is already booked" when a
    // CONFIRMED booking at this venue overlaps the event's real slot.
    const slotConflict = await findVenueSlotConflict({
      id: '__new__',
      venueId,
      fromDate: new Date(fromDate),
      toDate: new Date(toDate),
      event: { date: event.date, startTime: event.startTime, endTime: event.endTime },
    })
    if (slotConflict) {
      return NextResponse.json({ error: SLOT_TAKEN_MESSAGE, code: 'SLOT_TAKEN' }, { status: 409 })
    }

    // Batch 2 (24 Dec 2026) - a move to a venue in another city opens the
    // full refund offer like a date/time move: the organiser confirms first
    // (409 SCHEDULE_REFUND_CONFIRM, count + up to X), BEFORE any write below,
    // and every holder and guest gets one push after the change commits.
    // Drafts: no warning, no push. Same city: plan 'none', unchanged.
    const moveAt = new Date()
    const movePlan: ScheduleChangePlan | null = event.venueId !== venueId && event.status !== 'DRAFT'
      ? await planScheduleChange(eventId, await eventSchedule(event), await eventSchedule({ ...event, venueId }), moveAt)
      : null
    const gate = scheduleRefundGate(movePlan, body?.confirmScheduleRefund, formatINR)
    if (gate) return NextResponse.json(gate, { status: 409 })

    // Replace any existing booking request for this event (an organiser
    // rebooking a different venue shouldn't leave stale requests behind).
    // B1 (23 Dec) - a confirmed booking the owner later cancelled is kept:
    // it is the record that the event lost its venue (isVenueLost), so
    // ticket sales stay paused until a new booking is CONFIRMED.
    await prisma.venueBooking.deleteMany({ where: { eventId, NOT: { status: 'CANCELLED', confirmedAt: { not: null } } } })

    const booking = await prisma.venueBooking.create({
      data: {
        venueId,
        organiserId: organiser.id,
        eventId,
        fromDate: new Date(fromDate),
        toDate: new Date(toDate),
        status: 'PENDING',
        amount: amountCheck.value ?? 0,
      },
    })

    // B4 part 2 (23 Dec) - a new venue can mean a new city: older bookings
    // first store the OLD start and city as agreed, in the same
    // transaction, so a city change opens their full refund offer.
    // FIX-1 B (24 Dec 2026) - a move to another city stamps
    // Event.scheduleChangedAt in the same transaction (same city: not stamped).
    if (event.venueId !== venueId) {
      const old = await eventSchedule(event)
      const next = await eventSchedule({ ...event, venueId })
      const changedAt = moveAt
      await prisma.$transaction(async (tx: any) => {
        await backfillAgreedSchedule(tx, eventId, old)
        await tx.event.update({ where: { id: eventId }, data: { venueId, ...scheduleChangedAtData(scheduleChangeKind(old, next), changedAt) } })
      })
    } else {
      await prisma.event.update({ where: { id: eventId }, data: { venueId } })
    }

    if (movePlan && movePlan.kind !== 'none') {
      const plan = movePlan
      notifyAfterResponse(async () => {
        await notifyScheduleChange({ eventId, eventTitle: event.title, plan, changedAt: moveAt })
      }, 'venue-move')
    }

    return NextResponse.json(booking, { status: 201 })
  } catch (err) {
    console.error('Error creating venue booking:', err)
    return NextResponse.json({ error: 'Failed to create booking' }, { status: 500 })
  }
}
