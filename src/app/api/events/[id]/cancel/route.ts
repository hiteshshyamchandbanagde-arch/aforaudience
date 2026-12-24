// BUG-2612-054 B - organiser "Cancel event" (behind FLAG_CANCEL_EVENT).
//
// GET  -> what a cancel would do (counts for the confirm dialog).
// POST -> { reason } (10-300 chars). ONE transaction: Event -> CANCELLED,
//         active audience bookings -> CANCELLED, active venue bookings ->
//         CANCELLED by ORGANISER (refund DUE where the organiser had paid),
//         approved/pending/waitlisted applications -> REJECTED. Notices go
//         out after the commit; a failed notice is logged, never rolled back.
//         Cancelling twice is a no-op.
//
// B4 C (23 Dec) - the work itself lives in src/lib/event-cancel.server.ts
// (cancelEvent), shared with the venue-lost auto-cancel cron.
//
// The reason has no column (no schema change tonight): it goes into every
// notice and one audit log line ("[audit] event-cancelled").
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { ONLINE_PAID_BOOKINGS, parseCancelReason, planEventCancellation, planPerformanceCancellations } from '@/lib/event-cancellation'
import { countLineupArtists, loadCommitmentRows, loadPerformanceRows } from '@/lib/event-cancellation.server'
import { organiserCancelRefundPaise } from '@/lib/razorpay-oauth-payments'
import { cancelEvent, loadOAuthPaid } from '@/lib/event-cancel.server'
import { eventPendingRefunds } from '@/lib/refund-owed.server'

// R2 fix (22 Dec) - cancel popup line: what will be refunded in full
// online (tickets incl. the AforAudience fee; a venue booking paid online).
// Only when FLAG_RAZORPAY_CONNECT is on; absent otherwise (popup unchanged).
type RefundLine = { count: number; paise: number }
async function onlineRefundPreview(eventId: string, oauthPaid: { bookingId: string; amount: number }[]): Promise<{ tickets: RefundLine; venue: RefundLine; artists: RefundLine } | null> {
  if (!isFlagOn('RAZORPAY_CONNECT')) return null
  const venueRows = await prisma.venueBooking.findMany({
    where: { eventId, onlinePaymentId: { not: null }, onlineRefundStatus: null, status: { in: ['PENDING', 'CONFIRMED'] } },
    select: { onlineAmountPaise: true },
  })
  const tickets = { count: oauthPaid.length, paise: oauthPaid.reduce((a, p) => a + organiserCancelRefundPaise(p.amount), 0) }
  const venue = { count: venueRows.length, paise: venueRows.reduce((a, v) => a + (v.onlineAmountPaise ?? 0), 0) }
  // 23 Dec B2-A5 - artist buy-ins paid online, refunded in full on cancel.
  const artists = planPerformanceCancellations(await loadPerformanceRows(eventId)).buyInRefunds
  if (tickets.count === 0 && venue.count === 0 && artists.count === 0) return null
  return { tickets, venue, artists }
}
type Guard =
  | { ok: true; event: { id: string; title: string; date: Date; status: string; organiserId: string }; userId: string }
  | { ok: false; res: NextResponse }

async function guard(id: string): Promise<Guard> {
  if (!isFlagOn('CANCEL_EVENT')) return { ok: false, res: NextResponse.json({ error: 'Not found' }, { status: 404 }) }
  const session = await getServerSession(authOptions)
  if (!session?.user) return { ok: false, res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const user = await prisma.user.findUnique({ where: { id: (session.user as any).id } })
  if (!user) return { ok: false, res: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  const event = await prisma.event.findUnique({
    where: { id },
    select: { id: true, title: true, date: true, status: true, organiserId: true, organiser: { select: { userId: true } } },
  })
  if (!event) return { ok: false, res: NextResponse.json({ error: 'Event not found' }, { status: 404 }) }
  if (user.role !== 'ADMIN' && event.organiser.userId !== user.id) {
    return { ok: false, res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  if (event.status === 'COMPLETED') {
    return { ok: false, res: NextResponse.json({ error: 'This event has ended and can no longer be cancelled.' }, { status: 400 }) }
  }
  return { ok: true, event, userId: user.id }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const g = await guard(id)
    if (!g.ok) return g.res
    const rows = await loadCommitmentRows(id)
    const oauthPaid = await loadOAuthPaid(id)
    const plan = planEventCancellation(g.event, rows.bookings, rows.venueBookings, rows.applications, {
      oauthRefundableIds: new Set(oauthPaid.map((p) => p.bookingId)),
      lineupArtists: await countLineupArtists(id),
    })
    if (!plan.ok) return NextResponse.json({ ok: false, code: plan.code, onlinePaid: plan.onlinePaid })
    if (plan.noop) return NextResponse.json({ ok: true, alreadyCancelled: true })
    const onlineRefunds = await onlineRefundPreview(id, oauthPaid)
    return NextResponse.json({ ok: true, alreadyCancelled: false, counts: plan.counts, ...(onlineRefunds ? { onlineRefunds } : {}) })
  } catch (err) {
    console.error('Error previewing event cancellation:', err)
    return NextResponse.json({ error: 'Failed to load the event' }, { status: 500 })
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const g = await guard(id)
    if (!g.ok) return g.res
    const body = await req.json().catch(() => ({}))
    const reason = parseCancelReason(body?.reason)
    if (!reason.ok) return NextResponse.json({ error: reason.error, code: 'INVALID_REASON' }, { status: 400 })

    const outcome = await cancelEvent({ event: g.event, reason: reason.value, byUserId: g.userId, by: 'organiser' })
    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: `This event has ${outcome.onlinePaid} ticket(s) paid online. They can't be refunded automatically yet, so the event was not cancelled - contact us at info@aforaudience.com.`,
          code: ONLINE_PAID_BOOKINGS,
          onlinePaid: outcome.onlinePaid,
        },
        { status: 409 }
      )
    }
    if (outcome.noop) return NextResponse.json({ ok: true, alreadyCancelled: true })
    const { refundsFailed } = outcome

    const refundsPending = refundsFailed && isFlagOn('RAZORPAY_CONNECT') ? await eventPendingRefunds(id).catch(() => null) : null
    return NextResponse.json({
      ok: true, alreadyCancelled: false, counts: outcome.counts,
      ...(refundsFailed ? { refundsFailed } : {}),
      ...(refundsPending && refundsPending.count > 0 ? { refundsPending } : {}),
    })
  } catch (err) {
    console.error('Error cancelling event:', err)
    return NextResponse.json({ error: 'Failed to cancel the event' }, { status: 500 })
  }
}
