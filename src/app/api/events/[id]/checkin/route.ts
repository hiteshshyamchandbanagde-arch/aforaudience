import { CHECKIN_NOT_OPEN, checkInOpen } from '@/lib/checkin-window'
import { NextResponse } from 'next/server'
import { audienceUpiCheckInBlock } from '@/lib/audience-upi'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { PUBLIC_USER_SELECT } from '@/lib/public-select'
import { ensureFollowing } from '@/lib/follow'
import { normalizeTicketCode } from '@/lib/ticket-code'
import { checkinCounts, bookingPeople } from '@/lib/checkin-counts'
import { doorPayment } from '@/lib/door-banner'
import { entryPayStep, entryAmount, PAYMENT_DUE } from '@/lib/door-entry-payment'
import { doorReleaseStep, releasedFullBody, doorReleaseNotice, notifyDoorReleased, type DoorReleaseStep } from '@/lib/door-release.server'
import { releasedDoorMessage } from '@/lib/door-release'
import { normalizeGuestCode, buyerDoorDecision, guestDoorDecision, guestInMessage, buyerAdmitMessage, CANCELLED_DO_NOT_ADMIT } from '@/lib/guest-seat'

// Batch 3 item 2 - lock order for every door check-in: the event row first,
// then the booking row. POST /api/bookings takes the event lock before it
// writes booking rows (door release), so the same order never deadlocks, and
// a late arrival re-claiming released seats never races a new booking.
async function lockEventThenBooking(tx: any, eventId: string, bookingId: string) {
  await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${eventId} FOR UPDATE`
  await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`
}

// B3 C3 (23 Dec) - lock the booking row so two scans at the same moment
// (buyer QR + guest QR, or the same QR twice) are decided one after the
// other: people let in never exceed the seats bought. Batch 3 item 2: the
// lock is lockEventThenBooking (above).
// B7 FIX-1 (Hitesh, 23 Dec) - pay at the door, decided AFTER the door
// refusals and under the same row lock: the first person in (buyer or
// guest) pays for all seats. 'due' -> nobody is let in; 'record' -> paid
// is written here, once, and the caller checks the person in.
async function entryStep(tx: any, bookingId: string, confirmPaid: boolean, userId: string, now: Date) {
  const b = await tx.booking.findUnique({ where: { id: bookingId }, select: { paymentMethod: true, totalAmount: true, entryPaidAt: true, checkedInAt: true } })
  const inTags = await tx.companionTag.findMany({ where: { bookingId, status: 'ACCEPTED', checkedInAt: { not: null } }, select: { checkedInAt: true } })
  const step = entryPayStep(b, { guestsIn: inTags.length, guestInTimes: inTags.map((t: { checkedInAt: Date }) => t.checkedInAt), confirmPaid })
  if (step.kind === 'record') {
    await tx.booking.update({ where: { id: bookingId }, data: { entryPaidAt: now, entryPaidByUserId: userId } })
  }
  return step
}
/** The PAYMENT_DUE answer: nobody is checked in yet. */
function paymentDue(amount: number, seats: number, attendeeName: string | null, released?: { releasedAt: Date; seatsLeft: number }) {
  const collect = `Collect ₹${Math.round(amount).toLocaleString('en-IN')} for all ${seats} seats.`
  // Batch 3 item 2 - a released pay-at-door ticket whose seats are still
  // free: "Released at 18:30. Seats left: N" first, then the usual collect.
  if (released) {
    return NextResponse.json({ ok: false, reason: PAYMENT_DUE, amount, seatCount: seats, attendeeName, released: { at: released.releasedAt, seatsLeft: released.seatsLeft }, message: `${releasedDoorMessage(released.releasedAt, released.seatsLeft)}. ${collect}` }, { status: 409 })
  }
  return NextResponse.json({ ok: false, reason: PAYMENT_DUE, amount, seatCount: seats, attendeeName, message: collect }, { status: 409 })
}
/** Batch 3 item 2 - answer for a released booking (re-claimable or full). */
function releasedAnswer(rel: Extract<DoorReleaseStep, { kind: 'released' }>, b: { paymentMethod: string | null; totalAmount: number | null }, seats: number, attendeeName: string | null) {
  if (rel.canReadmit) return paymentDue(entryAmount(b), seats, attendeeName, rel)
  return NextResponse.json(releasedFullBody(rel, attendeeName), { status: 409 })
}

// B3 FIX-1 - a seat with an ACCEPTED guest belongs to that guest.
async function guestSeats(tx: any, bookingId: string): Promise<{ guestsIn: number; acceptedGuests: number }> {
  const tags = await tx.companionTag.findMany({ where: { bookingId, status: 'ACCEPTED' }, select: { checkedInAt: true } })
  return { acceptedGuests: tags.length, guestsIn: tags.filter((t: { checkedInAt: Date | null }) => !!t.checkedInAt).length }
}
/** The booking's accepted guests and their state, for the buyer scan result. */
async function guestList(bookingId: string) {
  const tags = await prisma.companionTag.findMany({
    where: { bookingId, status: 'ACCEPTED' },
    select: { id: true, checkedInAt: true, taggedUser: { select: { name: true, displayName: true } } },
    orderBy: { taggedUserId: 'asc' },
  })
  return tags.map((t: any) => ({ id: t.id, name: t.taggedUser.displayName || t.taggedUser.name || 'Guest', checkedInAt: t.checkedInAt }))
}

// Check-in/scan flow (EPIC N). The QR on the ticket PDF encodes booking.id
// as-is - see src/lib/ticket-pdf.ts. Manual entry takes the printed TICKET
// REF (Booking.ticketCode, BUG-2609-053) in any case/spacing, or a raw id. This endpoint is the actual anti-forgery gate:
// the QR value itself isn't signed, but it can only be redeemed once, only
// against the event it belongs to, and only by that event's Organiser/Admin.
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

    const body = await req.json()
    const code = typeof body?.code === 'string' ? body.code.trim() : ''
    // B7 FIX-1 - "Paid, let in" sends the same code again with entryPaid: true.
    const confirmPaid = body?.entryPaid === true
    const now = new Date()

    if (!code) {
      return NextResponse.json({ ok: false, reason: 'EMPTY', message: 'Scan a ticket or enter a booking code.' }, { status: 400 })
    }

    // B3 C3 - guest QR / guest ref (AFG-XXXX-XXXX): admits one named guest.
    const guestCode = normalizeGuestCode(code)
    if (guestCode) {
      const tag = await prisma.companionTag.findUnique({
        where: { guestCode },
        include: {
          booking: { select: { id: true, eventId: true } },
          taggedUser: { select: { name: true, displayName: true } },
          taggedBy: { select: { name: true, displayName: true } },
        },
      })
      if (!tag) {
        return NextResponse.json({ ok: false, reason: 'NOT_FOUND', message: 'No booking matches this code.' }, { status: 404 })
      }
      if (tag.booking.eventId !== eventId) {
        return NextResponse.json({ ok: false, reason: 'WRONG_EVENT', message: 'This ticket is for a different event.' }, { status: 409 })
      }
      const guestName = tag.taggedUser.displayName || tag.taggedUser.name || 'Guest'
      const hostName = tag.taggedBy.displayName || tag.taggedBy.name || 'host'
      if (tag.status !== 'ACCEPTED') {
        return NextResponse.json({ ok: false, reason: 'NOT_ACCEPTED', message: 'This guest ticket is no longer valid.' }, { status: 409 })
      }
      const result = await prisma.$transaction(async (tx: any) => {
        // Batch 3 item 2 - event row first, then the booking (same order as POST /api/bookings).
        await lockEventThenBooking(tx, eventId, tag.bookingId)
        const b = await tx.booking.findUnique({ where: { id: tag.bookingId }, select: { status: true, seats: true, checkedInAt: true } })
        const t = await tx.companionTag.findUnique({ where: { id: tag.id }, select: { checkedInAt: true } })
        const seats = bookingPeople(b.seats)
        const d = guestDoorDecision({ bookingStatus: b.status, seats, bookingCheckedInAt: b.checkedInAt, ...(await guestSeats(tx, tag.bookingId)), guestCheckedInAt: t.checkedInAt })
        if (!d.ok) return { d, seats, step: null, rel: null }
        // Batch 3 item 2 - a released pay-at-door booking: let in after
        // payment only while its seats are still free.
        const rel = await doorReleaseStep(tx, eventId, tag.bookingId, confirmPaid, now)
        if (rel.kind === 'released') return { d, seats, step: null, rel }
        const step = await entryStep(tx, tag.bookingId, confirmPaid, user.id, now)
        if (step.kind === 'due') return { d, seats, step, rel }
        await tx.companionTag.update({ where: { id: tag.id }, data: { checkedInAt: now, checkedInByUserId: user.id } })
        return { d, seats, step, rel }
      })
      // Batch 3 part C - this scan may have released other due bookings of
      // the show: push them once, after the commit (a rollback pushes nothing).
      if (result.rel) {
        const notice = doorReleaseNotice(result.rel, { bookingId: tag.bookingId, userId: tag.taggedUserId })
        notifyDoorReleased(notice.ids, notice.skip)
      }
      const d = result.d
      if (d.ok && result.rel?.kind === 'released') {
        const pb = await prisma.booking.findUnique({ where: { id: tag.bookingId }, select: { paymentMethod: true, totalAmount: true } })
        return releasedAnswer(result.rel, pb ?? { paymentMethod: null, totalAmount: 0 }, result.seats, guestName)
      }
      if (d.ok && result.step?.kind === 'due') return paymentDue(result.step.amount, result.seats, guestName)
      if (!d.ok) {
        return NextResponse.json({ ok: false, reason: d.reason, message: d.message, attendeeName: guestName, checkedInAt: d.at ?? null }, { status: 409 })
      }
      ensureFollowing(tag.taggedUserId, 'ORGANISER', event.organiserId).catch((err) =>
        console.error('[checkin] ensureFollowing nudge failed', err)
      )
      return NextResponse.json({
        ok: true,
        guest: true,
        attendeeName: guestName,
        hostName,
        admit: 1,
        // B7 FIX-1 - "Already paid ₹1,000 at 20:49" once anyone paid.
        payment: doorPayment(result.step ?? { kind: 'none' }, now),
        message: guestInMessage(guestName, hostName, d.inAfter, result.seats),
        checkedInAt: now,
      })
    }

    const ticketCode = normalizeTicketCode(code)
    const booking = await prisma.booking.findUnique({
      where: ticketCode ? { ticketCode } : { id: code },
      include: { user: { select: PUBLIC_USER_SELECT } },
    })

    if (!booking) {
      return NextResponse.json({ ok: false, reason: 'NOT_FOUND', message: 'No booking matches this code.' }, { status: 404 })
    }

    if (booking.eventId !== eventId) {
      return NextResponse.json({ ok: false, reason: 'WRONG_EVENT', message: 'This ticket is for a different event.' }, { status: 409 })
    }

    // GEN-2612-022 - a UPI ticket the organiser hasn't confirmed can't be
    // checked in; say why instead of a bare status.
    const upiBlock = audienceUpiCheckInBlock(booking)
    if (upiBlock) {
      return NextResponse.json({ ok: false, reason: 'UPI_NOT_CONFIRMED', message: upiBlock }, { status: 409 })
    }

    if (booking.status === 'CANCELLED' || booking.status === 'REFUNDED') {
      return NextResponse.json({ ok: false, reason: 'CANCELLED', message: CANCELLED_DO_NOT_ADMIT }, { status: 409 })
    }

    if (booking.status !== 'CONFIRMED') {
      return NextResponse.json({
        ok: false,
        reason: 'NOT_CONFIRMED',
        message: `Booking status is ${booking.status}, not confirmed - can't check in.`,
      }, { status: 409 })
    }

    // B3 FIX-1 - the buyer QR admits the buyer plus the seats without an
    // accepted guest; accepted guests stay expected. Under the row lock.
    const seats = bookingPeople(booking.seats)
    const door = await prisma.$transaction(async (tx: any) => {
      // Batch 3 item 2 - event row first, then the booking (same order as POST /api/bookings).
      await lockEventThenBooking(tx, eventId, booking.id)
      const b = await tx.booking.findUnique({ where: { id: booking.id }, select: { status: true, checkedInAt: true } })
      const d = buyerDoorDecision({ bookingStatus: b.status, seats, bookingCheckedInAt: b.checkedInAt, ...(await guestSeats(tx, booking.id)) })
      if (!d.ok) return { d, updated: null, step: null, rel: null }
      // Batch 3 item 2 - a released pay-at-door booking: let in after
      // payment only while its seats are still free.
      const rel = await doorReleaseStep(tx, eventId, booking.id, confirmPaid, now)
      if (rel.kind === 'released') return { d, updated: null, step: null, rel }
      const step = await entryStep(tx, booking.id, confirmPaid, user.id, now)
      if (step.kind === 'due') return { d, updated: null, step, rel }
      // D1 - checking in marks the booking Attended.
      const updated = await tx.booking.update({
        where: { id: booking.id },
        data: { checkedInAt: now, checkedInByUserId: user.id, attendance: 'ATTENDED' },
      })
      return { d, updated, step, rel }
    })
    // Batch 3 part C - push the bookings this scan released, after the commit.
    if (door.rel) {
      const notice = doorReleaseNotice(door.rel, { bookingId: booking.id, userId: booking.userId })
      notifyDoorReleased(notice.ids, notice.skip)
    }
    if (door.d.ok && door.rel?.kind === 'released') {
      return releasedAnswer(door.rel, booking, seats, booking.user.displayName || booking.user.name)
    }
    if (door.d.ok && door.step?.kind === 'due') {
      return paymentDue(door.step.amount, seats, booking.user.displayName || booking.user.name)
    }

    const guests = await guestList(booking.id)
    if (!door.d.ok) {
      return NextResponse.json({
        guests,
        ok: false,
        reason: door.d.reason,
        message: door.d.message,
        attendeeName: booking.user.displayName || booking.user.name,
        seats: booking.seats,
        checkedInAt: door.d.at ?? null,
      }, { status: 409 })
    }
    const updated = door.updated!
    const admit = door.d.admit

    // s60-auto-follow-organiser-on-attendance: attending a show earns
    // automatic early-notification access to that organiser's future
    // events, same silent-nudge pattern as the reviews route's ARTIST
    // follow-on-rating. Fire-and-forget, never blocks the check-in itself.
    ensureFollowing(booking.userId, 'ORGANISER', event.organiserId).catch((err) =>
      console.error('[checkin] ensureFollowing nudge failed', err)
    )

    return NextResponse.json({
      ok: true,
      attendeeName: booking.user.displayName || booking.user.name,
      seats: booking.seats,
      admit,
      guests,
      // B7 FIX-1 - "Already paid ₹1,000 at 20:49" for a pay-at-entry booking.
      payment: doorPayment(door.step ?? { kind: 'none' }, now),
      ...(admit < seats ? { message: buyerAdmitMessage(admit, seats) } : {}),
      checkedInAt: updated.checkedInAt,
    })
  } catch (err) {
    console.error('Error checking in booking:', err)
    return NextResponse.json({ ok: false, reason: 'ERROR', message: 'Check-in failed.' }, { status: 500 })
  }
}

// Summary counts for the scanner UI's "X of Y checked in" header.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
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

    // BUG-2612-011 - total/checkedIn stay tickets (bookings); people and
    // checkedInPeople are what the door header shows.
    const bookings = await prisma.booking.findMany({
      where: { eventId, status: 'CONFIRMED' },
      select: {
        seats: true,
        checkedInAt: true,
        companionTags: { where: { status: 'ACCEPTED' }, select: { checkedInAt: true } },
      },
    })
    const counts = checkinCounts(bookings.map((b) => ({ seats: b.seats, checkedInAt: b.checkedInAt, companions: b.companionTags })))

    return NextResponse.json({
      total: counts.tickets,
      checkedIn: counts.checkedInTickets,
      people: counts.people,
      checkedInPeople: counts.checkedInPeople,
      // B6 item 9 - the page shows "opens on the day" until then.
      checkInOpen: checkInOpen(event.date),
      eventDate: event.date,
    })
  } catch (err) {
    console.error('Error fetching check-in summary:', err)
    return NextResponse.json({ error: 'Failed to fetch summary' }, { status: 500 })
  }
}
