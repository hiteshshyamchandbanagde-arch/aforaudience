import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { canExtendDoorRelease, doorReleaseAt, istClock, DOOR_RELEASE_EXTRA_MIN, DOOR_EXTEND_NOT_ALLOWED } from '@/lib/door-release'

// Batch 3 item 2 (Hitesh, 23 Dec 2026) - pay at the door: the organiser can
// press "Wait 15 more minutes" ONCE on the door screen, before the release
// time (30 min before the start). Event.doorReleaseExtraMin goes 0 -> 15,
// guarded on 0 so two taps never add 30. Organiser of the event or Admin.
//   POST /api/events/:id/door-release  { action: 'extend' }


export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: eventId } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = await prisma.user.findUnique({ where: { id: (session.user as { id: string }).id } })
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, organiserId: true, date: true, startTime: true, doorReleaseExtraMin: true },
    })
    if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })
    if (user.role !== 'ADMIN') {
      const organiser = await prisma.organiser.findUnique({ where: { id: event.organiserId } })
      if (!organiser || organiser.userId !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const body = await req.json().catch(() => ({}))
    if (body?.action !== 'extend') return NextResponse.json({ error: 'Unknown action' }, { status: 400 })

    const now = new Date()
    if (!canExtendDoorRelease(event, now)) {
      return NextResponse.json(
        { error: 'The 15 extra minutes can be added once, before unpaid seats are released.', code: DOOR_EXTEND_NOT_ALLOWED },
        { status: 409 }
      )
    }
    const res = await prisma.event.updateMany({
      where: { id: eventId, doorReleaseExtraMin: 0 },
      data: { doorReleaseExtraMin: DOOR_RELEASE_EXTRA_MIN },
    })
    if (res.count === 0) {
      return NextResponse.json(
        { error: 'The 15 extra minutes can be added once, before unpaid seats are released.', code: DOOR_EXTEND_NOT_ALLOWED },
        { status: 409 }
      )
    }
    const releaseAt = doorReleaseAt({ ...event, doorReleaseExtraMin: DOOR_RELEASE_EXTRA_MIN })
    return NextResponse.json({ ok: true, doorReleaseExtraMin: DOOR_RELEASE_EXTRA_MIN, releaseAt, releaseAtLabel: istClock(releaseAt) })
  } catch (err) {
    console.error('[door-release] extend failed', err)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }
}
