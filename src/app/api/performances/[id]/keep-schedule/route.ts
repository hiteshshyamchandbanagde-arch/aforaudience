// Batch 4 C item 3 (25 Dec 2026) - "Stay" after a date, time, city or venue
// change: the event's current start and city become what the artist agreed
// to, so the leave offer closes (same as "Keep my ticket"). The artist on
// the row (or an admin) only, active rows only. Idempotent.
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
    const row = await prisma.performance.findUnique({
      where: { id },
      select: { id: true, cancelledAt: true, artist: { select: { userId: true } }, event: { select: { date: true, startTime: true, venue: { select: { city: true } } } } },
    })
    if (!row) return NextResponse.json({ error: 'Performance not found' }, { status: 404 })
    if (row.artist.userId !== user.id && user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (row.cancelledAt) return NextResponse.json({ error: 'This slot was already cancelled.' }, { status: 400 })
    await prisma.performance.update({ where: { id }, data: agreedScheduleOf(row.event) })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Error keeping a lineup slot after a schedule change:', err)
    return NextResponse.json({ error: 'Failed to keep the slot' }, { status: 500 })
  }
}
