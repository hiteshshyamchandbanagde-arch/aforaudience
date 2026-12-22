import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { bookingSections } from '@/lib/event-occupancy'
import { bookingSeatCount } from '@/lib/contribution-line'

// GEN-2612-022 - the organiser's "Awaiting your confirmation" list for a
// UPI_DIRECT event: bookings the audience marked paid (with UTR) and not yet
// confirmed. Organiser of the event only. Empty while the flag is OFF.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const event = await prisma.event.findUnique({
    where: { id },
    select: { paymentMode: true, organiser: { select: { userId: true } } },
  })
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
  if (event.organiser?.userId !== userId) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!isFlagOn('AUDIENCE_UPI') || event.paymentMode !== 'UPI_DIRECT') return NextResponse.json({ awaiting: [] })
  const rows = await prisma.booking.findMany({
    where: { eventId: id, status: 'PENDING', paymentMethod: 'DIRECT', upiPaidMarkedAt: { not: null }, upiConfirmedAt: null },
    orderBy: { upiPaidMarkedAt: 'asc' },
    select: {
      id: true,
      seats: true,
      status: true,
      totalAmount: true,
      upiUtr: true,
      upiPaidMarkedAt: true,
      user: { select: { displayName: true, name: true } },
      _count: { select: { bookingSeats: true, plusOnes: true } },
    },
  })
  return NextResponse.json({
    awaiting: rows.map((r) => ({
      id: r.id,
      name: r.user?.displayName || r.user?.name || '',
      seats: bookingSeatCount(r._count.bookingSeats, bookingSections({ status: 'CONFIRMED', seats: r.seats, plusOnes: r._count.plusOnes })),
      amount: r.totalAmount,
      utr: r.upiUtr,
      paidMarkedAt: r.upiPaidMarkedAt,
    })),
  })
}
