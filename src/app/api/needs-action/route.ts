import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { countAdminQueue } from '@/lib/admin-queue'
import { adminNeedsActionSources, buildNeedsAction, guestRequestWhere, isActionableGuestRequest, type NeedsActionSource } from '@/lib/needs-action'
import { isFlexRequestWaitingOn } from '@/lib/flex-requests'

// B5 (23 Dec 2026) - "Needs your action": the signed-in user's open items
// across every role they hold (organiser, artist, venue owner, audience,
// admin), built only from existing data. Small queries: counts and
// limited selects, run in parallel, no per-row lookups (no N+1). The
// rules (what is shown, which list, order, button) live in
// src/lib/needs-action.ts. ?count=1 returns just { count } for the badge.
export const dynamic = 'force-dynamic'

const LIMIT = 20
const RECENT_MS = 2 * 24 * 60 * 60 * 1000

type EventLite = { id: string; title: string; date: Date; startTime: string; status: string }
const EVENT_SELECT = { id: true, title: true, date: true, startTime: true, status: true } as const

const fromEvent = (e: EventLite | null | undefined) => ({
  eventId: e?.id ?? null,
  eventTitle: e?.title ?? null,
  eventDate: e?.date ?? null,
  eventStartTime: e?.startTime ?? null,
  eventStatus: e?.status ?? null,
})

const paiseToRupees = (p: number | null | undefined) => (p ?? 0) / 100

function isLostVenue(b: { status: string; directPayStatus: string | null }): boolean {
  return b.status === 'CANCELLED' || b.status === 'REFUNDED' || b.directPayStatus === 'EXPIRED' || b.directPayStatus === 'CANCELLED'
}

async function organiserSources(organiserId: string, now: Date): Promise<NeedsActionSource[]> {
  const recent = new Date(now.getTime() - RECENT_MS)
  const upcoming = { organiserId, date: { gte: recent }, status: { notIn: ['CANCELLED', 'COMPLETED'] as ('CANCELLED' | 'COMPLETED')[] } }
  const [apps, venueBookings, ticketRefunds, buyInRefunds, overlapAsks] = await Promise.all([
    prisma.application.groupBy({
      by: ['eventId'],
      where: { status: 'PENDING', event: upcoming },
      _count: { _all: true },
      take: LIMIT,
      orderBy: { eventId: 'asc' },
    }),
    prisma.venueBooking.findMany({
      where: { organiserId, eventId: { not: null }, fromDate: { gte: recent } },
      select: { id: true, eventId: true, status: true, directPayStatus: true, amount: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.payment.findMany({
      where: { refundStatus: 'FAILED', booking: { event: { organiserId } } },
      select: { id: true, refundOwedPaise: true, refundedPaise: true, booking: { select: { event: { select: EVENT_SELECT } } } },
      take: LIMIT,
    }),
    prisma.performance.findMany({
      where: { onlineRefundStatus: 'FAILED', compensationType: 'BUY_IN', event: { organiserId } },
      select: { id: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true, event: { select: EVENT_SELECT } },
      take: LIMIT,
    }),
    // Batch 4 B - overlap requests this organiser must answer (deadline = expiresAt).
    prisma.artistOverlapRequest.findMany({
      where: { status: 'PENDING', expiresAt: { gt: now }, blockingEvent: { organiserId } },
      select: { id: true, expiresAt: true, blockingEvent: { select: EVENT_SELECT } },
      orderBy: { expiresAt: 'asc' },
      take: LIMIT,
    }),
  ])

  // Latest venue booking per event decides that event's venue state.
  const latest = new Map<string, (typeof venueBookings)[number]>()
  for (const b of venueBookings) if (b.eventId && !latest.has(b.eventId)) latest.set(b.eventId, b)
  const eventIds = [...new Set([...apps.map((a) => a.eventId), ...latest.keys()])]
  const events = eventIds.length
    ? await prisma.event.findMany({ where: { id: { in: eventIds }, organiserId }, select: { ...EVENT_SELECT, venueId: true } })
    : []
  const byId = new Map(events.map((e) => [e.id, e]))

  const out: NeedsActionSource[] = []
  for (const a of apps) {
    const e = byId.get(a.eventId)
    if (e) out.push({ kind: 'ORG_REVIEW_APPLICATIONS', id: a.eventId, ...fromEvent(e), count: a._count._all })
  }
  for (const r of overlapAsks) out.push({ kind: 'ORG_ANSWER_OVERLAP', id: r.id, ...fromEvent(r.blockingEvent), deadline: r.expiresAt })
  for (const b of latest.values()) {
    const e = byId.get(b.eventId!)
    if (!e) continue
    if (b.status === 'PENDING' && b.directPayStatus === 'AWAITING_PAYMENT') {
      out.push({ kind: 'ORG_PAY_VENUE', id: b.id, ...fromEvent(e), amount: b.amount, deadline: b.expiresAt })
    } else if (b.status === 'PENDING' && b.directPayStatus === null) {
      out.push({ kind: 'ORG_WAITING_VENUE', id: b.id, ...fromEvent(e) })
    } else if (isLostVenue(b)) {
      out.push({ kind: 'ORG_VENUE_LOST', id: b.id, ...fromEvent(e) })
    }
  }
  // Refunds owed per event (balance too low on the connected account).
  const refundByEvent = new Map<string, { e: EventLite; paise: number }>()
  const addRefund = (e: EventLite, paise: number) => {
    const cur = refundByEvent.get(e.id)
    refundByEvent.set(e.id, { e, paise: (cur?.paise ?? 0) + Math.max(0, paise) })
  }
  for (const p of ticketRefunds) addRefund(p.booking.event, (p.refundOwedPaise ?? 0) - (p.refundedPaise ?? 0))
  for (const p of buyInRefunds) addRefund(p.event, (p.onlineRefundOwedPaise ?? 0) - (p.onlineRefundedPaise ?? 0))
  for (const { e, paise } of refundByEvent.values()) {
    if (paise > 0) out.push({ kind: 'ORG_REFUND_BALANCE', id: e.id, ...fromEvent(e), amount: paiseToRupees(paise) })
  }
  return out
}

async function artistSources(artistId: string, now: Date): Promise<NeedsActionSource[]> {
  const recent = new Date(now.getTime() - RECENT_MS)
  const [toPay, apps] = await Promise.all([
    prisma.performance.findMany({
      where: {
        artistId, compensationType: 'BUY_IN', cancelledAt: null, onlinePaidAt: null, event: { date: { gte: recent } },
        // Waiting on an online/direct payment, or (B5) paid at the venue.
        OR: [{ directPayStatus: 'AWAITING_PAYMENT' }, { paymentMethod: 'AT_ENTRY', directPayStatus: null }],
      },
      select: { id: true, buyInAmount: true, expiresAt: true, paymentMethod: true, event: { select: { ...EVENT_SELECT, artistPaymentMode: true } } },
      take: LIMIT,
    }),
    prisma.application.findMany({
      where: { artistId, status: { in: ['PENDING', 'WAITLISTED'] }, event: { date: { gte: recent } } },
      select: { id: true, event: { select: EVENT_SELECT } },
      take: LIMIT,
    }),
  ])
  const out: NeedsActionSource[] = []
  for (const p of toPay) {
    const atVenue = p.paymentMethod === 'AT_ENTRY' || p.event.artistPaymentMode === 'AT_VENUE'
    out.push({ kind: atVenue ? 'ARTIST_PAY_AT_VENUE' : 'ARTIST_PAY_BUYIN', id: p.id, ...fromEvent(p.event), amount: p.buyInAmount, deadline: atVenue ? null : p.expiresAt })
  }
  for (const a of apps) out.push({ kind: 'ARTIST_APPLICATION_REVIEW', id: a.id, ...fromEvent(a.event) })
  return out
}

async function venueOwnerSources(venueOwnerId: string, now: Date): Promise<NeedsActionSource[]> {
  const recent = new Date(now.getTime() - RECENT_MS)
  const [bookings, flex, refunds] = await Promise.all([
    prisma.venueBooking.findMany({
      where: {
        venue: { ownerId: venueOwnerId },
        status: 'PENDING',
        fromDate: { gte: recent },
        OR: [{ directPayStatus: null }, { directPayStatus: 'PAID_MARKED' }],
      },
      select: { id: true, eventId: true, directPayStatus: true, amount: true, expiresAt: true },
      orderBy: { fromDate: 'asc' },
      take: LIMIT,
    }),
    prisma.venueBookingRequest.findMany({
      where: { venue: { ownerId: venueOwnerId }, status: 'PENDING' },
      // Same rule as the Flexible Requests badge: only those waiting on the owner.
      select: { id: true, status: true, offers: { select: { proposedBy: true, createdAt: true }, orderBy: { createdAt: 'asc' as const } } },
      take: LIMIT,
    }),
    prisma.venueBooking.findMany({
      where: { venue: { ownerId: venueOwnerId }, onlineRefundStatus: 'FAILED' },
      select: { id: true, eventId: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true },
      take: LIMIT,
    }),
  ])
  const eventIds = [...new Set([...bookings, ...refunds].map((b) => b.eventId).filter((x): x is string => !!x))]
  const events = eventIds.length ? await prisma.event.findMany({ where: { id: { in: eventIds } }, select: EVENT_SELECT }) : []
  const byId = new Map(events.map((e) => [e.id, e]))
  const out: NeedsActionSource[] = []
  for (const b of bookings) {
    const e = b.eventId ? byId.get(b.eventId) : null
    if (b.directPayStatus === 'PAID_MARKED') out.push({ kind: 'VENUE_CONFIRM_PAYMENT', id: b.id, ...fromEvent(e), amount: b.amount, deadline: b.expiresAt })
    else out.push({ kind: 'VENUE_ACCEPT_REQUEST', id: b.id, ...fromEvent(e), amount: b.amount })
  }
  for (const r of flex) if (isFlexRequestWaitingOn(r, 'VENUE_OWNER', now.getTime())) out.push({ kind: 'VENUE_ACCEPT_REQUEST', id: r.id })
  for (const r of refunds) {
    const e = r.eventId ? byId.get(r.eventId) : null
    const paise = (r.onlineRefundOwedPaise ?? 0) - (r.onlineRefundedPaise ?? 0)
    if (paise > 0) out.push({ kind: 'VENUE_REFUND_BALANCE', id: r.id, ...fromEvent(e), amount: paiseToRupees(paise) })
  }
  return out
}

async function audienceSources(userId: string, now: Date): Promise<NeedsActionSource[]> {
  const [unpaid, guests] = await Promise.all([
    prisma.booking.findMany({
      where: { userId, status: 'PENDING', expiresAt: { gt: now }, upiPaidMarkedAt: null, paymentMethod: { not: 'AT_ENTRY' } },
      select: { id: true, totalAmount: true, expiresAt: true, event: { select: EVENT_SELECT } },
      take: LIMIT,
    }),
    prisma.companionTag.findMany({
      where: guestRequestWhere(userId),
      select: { id: true, status: true, booking: { select: { status: true, checkedInAt: true, event: { select: EVENT_SELECT } } } },
      take: LIMIT,
    }),
  ])
  return [
    ...unpaid.map((b): NeedsActionSource => ({ kind: 'AUDIENCE_FINISH_PAYMENT', id: b.id, ...fromEvent(b.event), amount: b.totalAmount, deadline: b.expiresAt })),
    ...guests
      .filter((g) => isActionableGuestRequest({ status: g.status, bookingStatus: g.booking.status, bookingCheckedInAt: g.booking.checkedInAt }))
      .map((g): NeedsActionSource => ({ kind: 'AUDIENCE_GUEST_REQUEST', id: g.id, ...fromEvent(g.booking.event) })),
  ]
}

// 25 Dec 2026 - what the admin can really act on (organisers, venue
// owners, genre requests, event notes), the same counts as the lists on
// /dashboard/admin/feedback. Events in PENDING_APPROVAL wait for a venue
// owner, not the admin, and are no longer counted.
async function adminSources(): Promise<NeedsActionSource[]> {
  return adminNeedsActionSources(await countAdminQueue(prisma))
}

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  const empty = { action: [], waiting: [], count: 0 }
  if (!userId) return NextResponse.json(empty, { status: 401 })
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, organiser: { select: { id: true } }, artist: { select: { id: true } }, venueOwner: { select: { id: true } } },
    })
    if (!user) return NextResponse.json(empty)
    const now = new Date()
    const parts = await Promise.all([
      user.organiser ? organiserSources(user.organiser.id, now) : [],
      user.artist ? artistSources(user.artist.id, now) : [],
      user.venueOwner ? venueOwnerSources(user.venueOwner.id, now) : [],
      audienceSources(userId, now),
      user.role === 'ADMIN' ? adminSources() : [],
    ])
    const result = buildNeedsAction(parts.flat(), now)
    const onlyCount = new URL(req.url).searchParams.get('count') === '1'
    return NextResponse.json(onlyCount ? { count: result.count } : result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[needs-action] failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ ...empty, error: 'Could not load your actions.' }, { status: 500 })
  }
}
