// Batch 4 part B item 3 (25 Dec 2026) - the artist's side.
// GET: the artist's own requests, one status per show applied to (Waiting /
// Approved / Not approved / No answer); both shows are their own.
// POST { eventId, overlapTimes }: ask again with new times (after a no only
// with different times). A yes given earlier no longer counts once the
// times change: both organisers are told.
// Batch 4 B2 - GET also holds NEEDS_TIMES (booked elsewhere since applying,
// no request yet) and MOVED (a yes whose times no longer fit) for the
// artist's open applications; the POST takes PENDING and WAITLISTED, and
// also changes times while waiting or after a yes.
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { artistRequestStatus, effectiveOverlapStatus, latestRequestFor, overlapAskPush, OPEN_APPLICATION_STATUSES } from '@/lib/artist-overlap'
import { artistOverlapGaps, createOverlapRequests, planOverlapAsk } from '@/lib/artist-overlap.server'

async function currentArtist() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id }, select: { id: true, role: true, displayName: true, name: true } })
  if (!user || user.role !== 'ARTIST') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  const artist = await prisma.artist.findUnique({ where: { userId: user.id }, select: { id: true } })
  if (!artist) return { error: NextResponse.json({ error: 'Artist profile not found' }, { status: 404 }) }
  return { user, artist }
}

export async function GET() {
  try {
    const me = await currentArtist()
    if ('error' in me) return me.error
    const now = new Date()
    const rows = await prisma.artistOverlapRequest.findMany({
      where: { artistId: me.artist.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        newEventId: true, blockingPerformanceId: true, status: true, expiresAt: true, leaveAt: true, arriveAt: true, createdAt: true,
        blockingEvent: { select: { id: true, title: true, date: true, startTime: true, endTime: true } },
        newEvent: { select: { id: true, date: true, startTime: true, endTime: true } },
      },
    })
    const byEvent: Record<string, Array<{ status: string; show: string; expiresAt: string }>> = {}
    const seen = new Set<string>()
    for (const r of rows) {
      const k = `${r.newEventId}:${r.blockingPerformanceId}`
      if (seen.has(k)) continue // newest first: the latest request per pair decides
      seen.add(k)
      // B2 item 1 - a yes whose times no longer fit reads MOVED, not Approved.
      const status = artistRequestStatus(r, r.blockingEvent, r.newEvent, now)
      if (status === 'WITHDRAWN' || status === 'MOVED') continue // MOVED comes from the gaps below
      ;(byEvent[r.newEventId] ||= []).push({ status, show: r.blockingEvent.title, expiresAt: r.expiresAt.toISOString() })
    }
    // B2 item 1 - open applications booked elsewhere since: NEEDS_TIMES / MOVED.
    const gaps = await artistOverlapGaps(prisma, me.artist.id, now)
    for (const [eventId, list] of Object.entries(gaps)) {
      for (const g of list) (byEvent[eventId] ||= []).push({ status: g.status, show: g.show, expiresAt: '' })
    }
    return NextResponse.json(byEvent)
  } catch (err) {
    console.error('[artist-overlap GET] error:', err)
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const me = await currentArtist()
    if ('error' in me) return me.error
    const { eventId, overlapTimes } = await req.json().catch(() => ({}))
    if (!eventId) return NextResponse.json({ error: 'Missing eventId' }, { status: 400 })
    // B2 item 2 - a waitlisted artist may ask too; the waitlist status stays.
    const application = await prisma.application.findFirst({ where: { eventId, artistId: me.artist.id, status: { in: [...OPEN_APPLICATION_STATUSES] } }, select: { id: true } })
    if (!application) return NextResponse.json({ error: 'No open application for this show' }, { status: 409 })

    const now = new Date()
    const before = await prisma.artistOverlapRequest.findMany({
      where: { artistId: me.artist.id, newEventId: eventId },
      select: { blockingPerformanceId: true, status: true, expiresAt: true, leaveAt: true, arriveAt: true, createdAt: true },
    })
    // A re-ask replaces the earlier answer, so a yes no longer counts: the
    // gate would pass on a yes, so planOverlapAsk is asked to plan anyway.
    const plan = await planOverlapAsk(prisma, me.artist.id, eventId, overlapTimes, now, { force: true })
    if (!plan) return NextResponse.json({ error: 'You have no other show at this time' }, { status: 409 })
    if ('status' in plan) return NextResponse.json(plan.body, { status: plan.status })
    await prisma.$transaction((tx) => createOverlapRequests(tx, me.artist.id, eventId, plan.asks))

    const event = await prisma.event.findUnique({ where: { id: eventId }, select: { id: true, title: true, date: true, startTime: true, endTime: true, organiser: { select: { userId: true } } } })
    const artistName = me.user.displayName || me.user.name || 'An artist'
    let yesVoided = false
    for (const a of plan.asks) {
      const prev = latestRequestFor(a.performanceId, before)
      // B2 item 5 - a yes from the same organiser: they are asked again themselves (push below), no "other organiser" push.
      if (prev && effectiveOverlapStatus(prev, now) === 'APPROVED' && a.perf.event.organiser.userId !== event?.organiser.userId) yesVoided = true
      const push = overlapAskPush(artistName, a.perf.event, event!, a.leaveAt, a.arriveAt, a.expiresAt, now)
      notifyAfterResponse(() => sendPushToUser(a.perf.event.organiser.userId, { ...push, url: '/dashboard/organiser' }), 'overlap-ask-again')
    }
    if (yesVoided && event) {
      notifyAfterResponse(
        () => sendPushToUser(event.organiser.userId, {
          title: 'Artist changed their times',
          body: `${artistName} changed their times for "${event.title}". The other organiser is asked again.`,
          url: `/dashboard/organiser/events/${event.id}#applications`,
        }),
        'overlap-times-changed'
      )
    }
    return NextResponse.json({ status: 'PENDING' }, { status: 201 })
  } catch (err) {
    console.error('[artist-overlap POST] error:', err)
    return NextResponse.json({ error: 'Failed to send' }, { status: 500 })
  }
}
