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
// The reason has no column (no schema change tonight): it goes into every
// notice and one audit log line ("[audit] event-cancelled").
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import {
  ONLINE_PAID_BOOKINGS,
  cancellationMessage,
  parseCancelReason,
  planEventCancellation,
  planPerformanceCancellations,
} from '@/lib/event-cancellation'
import { countLineupArtists, loadCommitmentRows, loadPerformanceRows } from '@/lib/event-cancellation.server'
import { organiserCancelRefundPaise } from '@/lib/razorpay-oauth-payments'
import { refundOAuthBooking } from '@/lib/razorpay-oauth-payments.server'
import { refundVenueBooking } from '@/lib/venue-online-pay.server'
import { refundArtistPayment } from '@/lib/artist-online-pay.server'
import { eventPendingRefunds } from '@/lib/refund-owed.server'

// R2 / GEN-2612-014 - confirmed bookings paid into the organiser's own
// Razorpay account (OAuth). Refundable (in full, incl. the fee) only while
// FLAG_RAZORPAY_CONNECT is on; otherwise they keep blocking as before.
async function loadOAuthPaid(eventId: string): Promise<{ bookingId: string; amount: number }[]> {
  if (!isFlagOn('RAZORPAY_CONNECT')) return []
  return prisma.payment.findMany({
    where: {
      booking: { eventId, status: 'CONFIRMED' },
      razorpayAccountId: { not: null },
      razorpayPaymentId: { not: null },
      status: { in: ['VERIFIED', 'WEBHOOK_CONFIRMED'] },
    },
    select: { bookingId: true, amount: true },
  })
}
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
import { notifyAfterResponse, sendPushToUser } from '@/lib/push'
import { notifyGuestsOfCancel } from '@/lib/guest-seat.server'
import { sendEventCancelledEmail } from '@/lib/email'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'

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

    const now = new Date()
    const oauthPaid = await loadOAuthPaid(id)
    const oauthRefundableIds = new Set(oauthPaid.map((p) => p.bookingId))
    const outcome = await prisma.$transaction(async (tx: any) => {
      const rows = await loadCommitmentRows(id, tx)
      const current = await tx.event.findUnique({ where: { id }, select: { status: true } })
      const plan = planEventCancellation(current ?? g.event, rows.bookings, rows.venueBookings, rows.applications, { now, oauthRefundableIds, lineupArtists: await countLineupArtists(id, tx) })
      if (!plan.ok || plan.noop) return plan
      // Guarded on "not yet cancelled" so a double tap cancels once.
      const flipped = await tx.event.updateMany({ where: { id, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED' } })
      if (flipped.count === 0) return { ok: true as const, noop: true as const }
      if (plan.bookingIds.length > 0) {
        await tx.booking.updateMany({
          where: { id: { in: plan.bookingIds }, status: { in: ['PENDING', 'CONFIRMED'] } },
          data: { status: 'CANCELLED', cancelledAt: now, refundAmount: 0 },
        })
      }
      for (const u of plan.venueBookings) {
        const vb = rows.venueBookings.find((r) => r.id === u.id)!
        await tx.venueBooking.update({
          where: { id: u.id },
          data: {
            status: 'CANCELLED',
            ...(vb.directPayStatus ? { directPayStatus: 'CANCELLED' } : {}),
            cancelledBy: 'ORGANISER',
            cancelledAt: now,
            ...(u.directRefundStatus ? { directRefundStatus: u.directRefundStatus } : {}),
          },
        })
      }
      if (plan.applicationIds.length > 0) {
        await tx.application.updateMany({ where: { id: { in: plan.applicationIds } }, data: { status: 'REJECTED' } })
      }
      // 23 Dec B2-A1 - the lineup rows go too (cancelled by the ORGANISER),
      // so no artist sees CONFIRMED / Pay buy-in on a cancelled event.
      const perf = planPerformanceCancellations(await loadPerformanceRows(id, tx))
      for (const u of perf.updates) {
        await tx.performance.updateMany({
          where: { id: u.id, cancelledAt: null },
          data: {
            cancelledAt: now,
            cancelledBy: 'ORGANISER',
            ...(u.directPayStatus ? { directPayStatus: u.directPayStatus } : {}),
            ...(u.directRefundStatus ? { directRefundStatus: u.directRefundStatus } : {}),
          },
        })
      }
      return { ...plan, artistRefundIds: perf.onlineRefundIds }
    })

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

    // R2 - organiser cancelled: full refund incl. the AforAudience fee,
    // through the organiser's token. Idempotent per booking (Payment
    // refundStatus claim). R2 fix: a failure stays owed (FAILED) and the
    // cron retries it hourly; the response reports it as refundsPending.
    let refundsFailed = 0
    for (const p of oauthPaid) {
      if (!outcome.bookingIds.includes(p.bookingId)) continue
      try {
        const r = await refundOAuthBooking({ bookingId: p.bookingId, organiserId: g.event.organiserId, amountPaise: organiserCancelRefundPaise(p.amount), reason: 'event_cancelled' })
        if (r) await prisma.booking.update({ where: { id: p.bookingId }, data: { status: 'REFUNDED', refundAmount: r.amount / 100 } })
      } catch (err) {
        refundsFailed++
        console.error('[event-cancel] OAuth refund failed', { eventId: id, bookingId: p.bookingId }, err)
      }
    }

    // R3 / GEN-2612-024 - a venue booking paid online into the owner's
    // Razorpay account is refunded in full from that account (organiser
    // cancels = full refund). Idempotent (onlineRefundStatus claim); does
    // nothing for direct-pay bookings. refund.processed marks it RECEIVED.
    for (const u of outcome.venueBookings) {
      try {
        await refundVenueBooking(u.id, 'event_cancelled')
      } catch (err) {
        refundsFailed++
        console.error('[event-cancel] venue online refund failed', { eventId: id, venueBookingId: u.id }, err)
      }
    }

    // R4 / GEN-2612-025 - an artist buy-in paid online into the organiser's
    // account is refunded in full to the artist (decision table in
    // src/lib/artist-online-pay.ts; organiser-paid fees: no automatic
    // refund). Idempotent; failures stay owed and the cron retries hourly.
    // 23 Dec B2-A6 - only rows that were still active at cancel time: an
    // artist who withdrew earlier (e.g. under 7 days = no refund) keeps it.
    for (const apId of outcome.artistRefundIds) {
      try {
        await refundArtistPayment(apId, 'event_cancelled')
      } catch (err) {
        refundsFailed++
        console.error('[event-cancel] artist online refund failed', { eventId: id, performanceId: apId }, err)
      }
    }

    console.info('[audit] event-cancelled', JSON.stringify({
      eventId: id, byUserId: g.userId, at: now.toISOString(), reason: reason.value, counts: outcome.counts,
    }))

    const ev = { id, title: g.event.title, dateLabel: formatDate(g.event.date, 'medium', 'en'), reason: reason.value }
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
    const notices = outcome.notices
    // B3 B2 (23 Dec) - guests on the cancelled bookings are told their seat is gone.
    const cancelledBookingIds: string[] = outcome.bookingIds
    notifyAfterResponse(async () => {
      for (const bid of cancelledBookingIds) await notifyGuestsOfCancel(bid, 'ORGANISER')
    }, 'event-cancel-guests')
    notifyAfterResponse(async () => {
      const emailIds = notices.filter((n) => n.kind !== 'artist').map((n) => n.userId)
      const users = emailIds.length > 0
        ? await prisma.user.findMany({ where: { id: { in: emailIds } }, select: { id: true, email: true } })
        : []
      const emailOf = new Map(users.map((u: { id: string; email: string | null }) => [u.id, u.email]))
      // B9-10 - each holder's push names what comes back online (in full).
      const refundByBooking = new Map(oauthPaid.map((p) => [p.bookingId, organiserCancelRefundPaise(p.amount) / 100]))
      for (const n of notices) {
        const msg = cancellationMessage(n.kind === 'audience' ? { ...n, refund: refundByBooking.get(n.bookingId) } : n, ev, formatINR)
        try {
          await sendPushToUser(n.userId, msg)
        } catch (err) {
          console.error('[event-cancel] push failed', { eventId: id, kind: n.kind }, err)
        }
        const to = n.kind === 'artist' ? null : emailOf.get(n.userId)
        if (to) {
          try {
            await sendEventCancelledEmail(to, msg, `${appUrl}${msg.url}`)
          } catch (err) {
            console.error('[event-cancel] email failed', { eventId: id, kind: n.kind }, err)
          }
        }
      }
    }, 'event-cancelled')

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
