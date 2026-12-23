import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { generateTicketPdf, type TicketData } from '@/lib/ticket-pdf'
import { ensureGuestCode } from '@/lib/guest-seat.server'
import { dueAtDoorNote } from '@/lib/door-entry-payment'
import { bookingPeople } from '@/lib/checkin-counts'
import { isEventVenueLost } from '@/lib/venue-lost.server'
import { ticketVenueFields } from '@/lib/venue-lost'

// GET /api/companions/[tagId]/ticket - B3 C2 (23 Dec). The accepted
// guest's own "GUEST TICKET - ADMIT 1" PDF: same PDF code as the buyer's
// ticket, QR + ref = guest code, "Guest of <host>", no price. Only the
// guest (or an admin), only while the tag is ACCEPTED and the host's
// booking is CONFIRMED.
export async function GET(_req: Request, { params }: { params: Promise<{ tagId: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id }, select: { id: true, role: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { tagId } = await params

  const tag = await prisma.companionTag.findUnique({
    where: { id: tagId },
    include: {
      taggedUser: { select: { name: true, displayName: true } },
      taggedBy: { select: { name: true, displayName: true } },
      booking: { include: { event: { include: { venue: true } } } },
    },
  })
  if (!tag) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (tag.taggedUserId !== user.id && user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (tag.status !== 'ACCEPTED' || tag.booking.status !== 'CONFIRMED') {
    return NextResponse.json({ error: 'Guest ticket only available for a confirmed seat' }, { status: 400 })
  }
  const guestCode = tag.guestCode ?? (await ensureGuestCode(tag.id))
  if (!guestCode) return NextResponse.json({ error: 'Guest ticket unavailable' }, { status: 500 })

  const b = tag.booking
  const data: TicketData = {
    bookingId: b.id,
    ticketCode: null,
    eventTitle: b.event.title,
    eventDate: b.event.date,
    eventStartTime: b.event.startTime,
    eventEndTime: b.event.endTime,
    // B7 item 4 - no cancelled venue on the guest PDF.
    ...ticketVenueFields(b.event.venue, await isEventVenueLost(b.event.id)),
    seats: {},
    totalAmount: 0,
    subtotalAmount: 0,
    bookingFeeAmount: 0,
    attendeeName: tag.taggedUser.displayName || tag.taggedUser.name || 'Guest',
    purchasedAt: tag.respondedAt ?? tag.createdAt,
    guest: { hostName: tag.taggedBy.displayName || tag.taggedBy.name || 'Host', guestCode },
    // B7 FIX-1 - the whole booking is due from whoever enters first.
    doorNote: b.entryPaidAt ? null : dueAtDoorNote(b, bookingPeople(b.seats)),
  }
  const pdf = await generateTicketPdf(data)
  return new NextResponse(pdf as any, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="aforaudience-guest-ticket-${guestCode}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
