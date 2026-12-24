// B4 part 2 (23 Dec 2026) - "Keep my ticket" after a date, time or city
// change: the event's current start and city become what the holder agreed
// to, so the full refund offer closes (src/lib/venue-change-refund.ts).
// Owner (or admin) only, CONFIRMED only. Idempotent.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { agreedScheduleOf } from '@/lib/venue-change-refund'

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id }, select: { id: true, role: true } })
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const booking = await prisma.booking.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true, event: { select: { date: true, startTime: true, venue: { select: { city: true } } } } },
    })
    if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
    if (booking.userId !== user.id && user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (booking.status !== 'CONFIRMED') return NextResponse.json({ error: 'Only a confirmed ticket can be kept.' }, { status: 400 })
    await prisma.booking.update({ where: { id }, data: agreedScheduleOf(booking.event) })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Error keeping ticket after a schedule change:', err)
    return NextResponse.json({ error: 'Failed to keep the ticket' }, { status: 500 })
  }
}
