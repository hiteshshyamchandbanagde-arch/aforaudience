import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { generateTicketPdf, type TicketData } from '@/lib/ticket-pdf'
import { formatSeatLabels } from '@/lib/seat-labels'
import { ensureTicketCode } from '@/lib/assign-ticket-code'
import { ticketErrorRedirect } from '@/lib/ticket-download-error'
import { dueAtDoorNote } from '@/lib/door-entry-payment'
import { ticketDoorReleaseNote } from '@/lib/door-release'
import { bookingPeople } from '@/lib/checkin-counts'

// GET /api/bookings/[id]/ticket
//
// Streams the ticket PDF for a booking. Auth-gated (owner or admin) and
// only issues a PDF for CONFIRMED bookings — a PENDING reservation is
// not a ticket. Regenerates the PDF from live booking data on every
// request; we deliberately don't cache/store PDFs.
//
// Why regenerate rather than store:
//   1. Booking data is small; PDF generation takes ~150-300ms — fast
//      enough to feel instant.
//   2. Avoids the "where does the file live" question (S3? Supabase
//      Storage? R2?) which is out of scope for this checkpoint.
//   3. Sidesteps stale-cache bugs: if we ever update the ticket layout,
//      old bookings' next download gets the new layout automatically.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let bookingIdForError: string | null = null
  try {
    const { id } = await params
    bookingIdForError = id

    const session = await getServerSession(authOptions)
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const user = await prisma.user.findUnique({
      where: { id: (session.user as any).id },
    })
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: true,
        event: { include: { venue: true } },
        bookingSeats: { include: { seat: true } },
        // Session 65 (Hitesh feedback) - "Going with" line on the PDF
        // itself, since the PDF is the artifact that actually gets
        // shown/shared/printed, not just viewed in-app.
        companionTags: {
          select: { status: true, taggedUser: { select: { name: true, displayName: true } } },
        },
      },
    })
    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    }
    if (booking.userId !== user.id && user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (booking.status !== 'CONFIRMED') {
      return NextResponse.json(
        { error: 'Ticket only available for confirmed bookings' },
        { status: 400 }
      )
    }

    const ticketCode = booking.ticketCode ?? (await ensureTicketCode(booking.id))
    const data: TicketData = {
      bookingId: booking.id,
      ticketCode,
      eventTitle: booking.event.title,
      eventDate: booking.event.date,
      eventStartTime: booking.event.startTime,
      eventEndTime: booking.event.endTime,
      venueName: booking.event.venue?.name ?? null,
      venueCity: booking.event.venue?.city ?? null,
      seats: (booking.seats as Record<string, number>) ?? {},
      seatLabels: formatSeatLabels(booking.bookingSeats.map((bs: { seat: { level: string; row: string; number: string } }) => bs.seat)),
      totalAmount: booking.totalAmount,
      subtotalAmount: booking.subtotalAmount,
      bookingFeeAmount: booking.bookingFeeAmount,
      payAtEntry: booking.paymentMethod === 'AT_ENTRY',
      // B7 FIX-1 - keeps its amount and adds: whoever enters first pays for everyone.
      doorNote: booking.entryPaidAt || bookingPeople(booking.seats) < 2 ? null : dueAtDoorNote(booking, bookingPeople(booking.seats)),
      // Batch 3 item 2 - unpaid pay-at-door seats are released 30 min before the start.
      doorReleaseNote: ticketDoorReleaseNote(booking, booking.event),
      attendeeName:
        booking.user?.displayName ?? booking.user?.name ?? 'Guest',
      purchasedAt: booking.createdAt,
      companions: booking.companionTags.map((t: { status: 'PENDING' | 'ACCEPTED' | 'DECLINED'; taggedUser: { name: string; displayName: string | null } }) => ({
        name: t.taggedUser.displayName || t.taggedUser.name,
        status: t.status,
      })),
    }

    const pdfBytes = await generateTicketPdf(data)

    return new NextResponse(pdfBytes as any, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="aforaudience-ticket-${ticketCode ?? booking.id}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    console.error('[ticket.GET] error:', err)
    // BUG-2612-028 - a browser gets the friendly page (Retry + My
    // Tickets), never this raw JSON.
    const friendly = ticketErrorRedirect(req, bookingIdForError)
    if (friendly) return NextResponse.redirect(friendly, 303)
    return NextResponse.json(
      { error: 'Failed to generate ticket' },
      { status: 500 }
    )
  }
}
