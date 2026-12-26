// Batch 4 part B items 4 and 5 (25 Dec 2026) - the overlap requests on one
// show, for its organiser (or an admin): asNew = artists who applied here
// while booked elsewhere (B's view), asBooked = artists booked here who ask
// to play another show at the same time (A's view, with the request id to
// answer). Neither list carries the other show's title, id or organiser.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { eventOverlapNeedsTimes, OVERLAP_VIEW_SELECT, overlapViewFor, type OverlapViewRow } from '@/lib/artist-overlap.server'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = await prisma.user.findUnique({ where: { id: (session.user as any).id }, select: { id: true, role: true } })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    const event = await prisma.event.findUnique({ where: { id }, select: { organiser: { select: { userId: true } } } })
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    if (user.role !== 'ADMIN' && event.organiser.userId !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const now = new Date()
    // B2 item 1 - asNew also holds open applicants booked elsewhere since
    // applying, with no request yet (NEEDS_TIMES: only the other show's time and area).
    const [asNewRows, asBookedRows, needsTimes] = await Promise.all([
      prisma.artistOverlapRequest.findMany({ where: { newEventId: id }, select: OVERLAP_VIEW_SELECT, orderBy: { createdAt: 'desc' }, take: 200 }),
      prisma.artistOverlapRequest.findMany({ where: { blockingEventId: id }, select: OVERLAP_VIEW_SELECT, orderBy: { createdAt: 'desc' }, take: 200 }),
      eventOverlapNeedsTimes(prisma, id, now),
    ])
    return NextResponse.json({
      asNew: [...overlapViewFor(asNewRows as unknown as OverlapViewRow[], 'new', now), ...needsTimes],
      asBooked: overlapViewFor(asBookedRows as unknown as OverlapViewRow[], 'booked', now),
    })
  } catch (err) {
    console.error('[event overlaps GET] error:', err)
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  }
}
