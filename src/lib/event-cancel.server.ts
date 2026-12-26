// B4 C (23 Dec 2026) - the ONE event-cancel path, shared by the organiser's
// Cancel event (src/app/api/events/[id]/cancel/route.ts) and the cron's
// venue-lost auto-cancel (src/lib/venue-lost-auto-cancel.server.ts). Moved
// out of the route unchanged: one transaction (event, bookings, venue
// bookings, applications, lineup), then full refunds incl. the fee (tickets,
// venue, artist buy-ins), audit line and notices. Cancelling twice is a
// no-op (guarded flip). `by: 'system'` only changes the notice wording.
import { closeOpenOverlapRequests } from '@/lib/artist-overlap.server'
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { autoCancelData, cancellationMessage, planEventCancellation, planPerformanceCancellations } from '@/lib/event-cancellation'
import { countLineupArtists, loadCommitmentRows, loadPerformanceRows } from '@/lib/event-cancellation.server'
import { organiserCancelRefundPaise } from '@/lib/razorpay-oauth-payments'
import { refundOAuthBooking } from '@/lib/razorpay-oauth-payments.server'
import { refundVenueBooking } from '@/lib/venue-online-pay.server'
import { refundArtistPayment } from '@/lib/artist-online-pay.server'
import { notifyAfterResponse, sendPushToUser } from '@/lib/push'
import { notifyGuestsOfCancel } from '@/lib/guest-seat.server'
import { sendEventCancelledEmail } from '@/lib/email'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'

// R2 / GEN-2612-014 - confirmed bookings paid into the organiser's own
// Razorpay account (OAuth). Refundable (in full, incl. the fee) only while
// FLAG_RAZORPAY_CONNECT is on; otherwise they keep blocking as before.
export async function loadOAuthPaid(eventId: string): Promise<{ bookingId: string; amount: number }[]> {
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

export type CancelEventResult =
  | { ok: false; onlinePaid: number }
  | { ok: true; noop: true }
  | { ok: true; noop: false; counts: { tickets: number; seats: number; venueBookings: number; artists: number; refundDue: number }; refundsFailed: number }

export async function cancelEvent(p: {
  event: { id: string; title: string; date: Date; organiserId: string }
  reason: string
  byUserId: string | null
  by: 'organiser' | 'system'
}): Promise<CancelEventResult> {
  const { event, reason, byUserId, by } = p
  const id = event.id
  const now = new Date()
  const oauthPaid = await loadOAuthPaid(id)
  const oauthRefundableIds = new Set(oauthPaid.map((p) => p.bookingId))
  const outcome = await prisma.$transaction(async (tx: any) => {
    const rows = await loadCommitmentRows(id, tx)
    const current = await tx.event.findUnique({ where: { id }, select: { status: true } })
    const plan = planEventCancellation(current ?? { status: 'CANCELLED' }, rows.bookings, rows.venueBookings, rows.applications, { now, oauthRefundableIds, lineupArtists: await countLineupArtists(id, tx) })
    if (!plan.ok || plan.noop) return plan
    // Guarded on "not yet cancelled" so a double tap cancels once.
    // Batch 4 A2 item 4 - the automatic cancel records when it happened (same
    // instant as the rows' cancelledAt), so the screens can say "Cancelled
    // automatically" instead of "by the organiser". The organiser's cancel
    // leaves it null.
    const flipped = await tx.event.updateMany({ where: { id, status: { not: 'CANCELLED' } }, data: autoCancelData(by, now) })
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
    const perf = planPerformanceCancellations(await loadPerformanceRows(id, tx), { eventDate: event.date, now })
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
    // Batch 4 B - overlap requests on this show (either side) close.
    await closeOpenOverlapRequests(tx, { eventId: id }, now)
    return { ...plan, artistRefundIds: perf.onlineRefundIds }
  })

  if (!outcome.ok) return { ok: false, onlinePaid: outcome.onlinePaid }
  if (outcome.noop) return { ok: true, noop: true }

  // R2 - organiser cancelled: full refund incl. the AforAudience fee,
  // through the organiser's token. Idempotent per booking (Payment
  // refundStatus claim). R2 fix: a failure stays owed (FAILED) and the
  // cron retries it hourly; the response reports it as refundsPending.
  let refundsFailed = 0
  for (const p of oauthPaid) {
    if (!outcome.bookingIds.includes(p.bookingId)) continue
    try {
      const r = await refundOAuthBooking({ bookingId: p.bookingId, organiserId: event.organiserId, amountPaise: organiserCancelRefundPaise(p.amount), reason: 'event_cancelled' })
      if (r) await prisma.booking.update({ where: { id: p.bookingId }, data: { status: 'REFUNDED', refundAmount: r.amount / 100 } })
    } catch (err) {
      refundsFailed++
      console.error('[event-cancel] OAuth refund failed', { eventId: id, bookingId: p.bookingId }, err)
    }
  }

  // R3 / GEN-2612-024 - a venue booking paid online into the owner's
  // Razorpay account is refunded from that account by the one 7-day rule
  // (the organiser cancelling = the payer: full at 7+ India days, none
  // under 7; the automatic venue-lost cancel counts the same, and a venue
  // the owner cancelled was already refunded in full). Idempotent (onlineRefundStatus claim); does
  // nothing for direct-pay bookings. refund.processed marks it RECEIVED.
  for (const u of outcome.venueBookings) {
    try {
      await refundVenueBooking(u.id, 'event_cancelled', undefined, now)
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
      await refundArtistPayment(apId, 'event_cancelled', { now })
    } catch (err) {
      refundsFailed++
      console.error('[event-cancel] artist online refund failed', { eventId: id, performanceId: apId }, err)
    }
  }

  console.info('[audit] event-cancelled', JSON.stringify({
    eventId: id, byUserId, by, at: now.toISOString(), reason, counts: outcome.counts,
  }))

  const ev = { id, title: event.title, dateLabel: formatDate(event.date, 'medium', 'en'), reason }
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  const notices = outcome.notices
  // B3 B2 (23 Dec) - guests on the cancelled bookings are told their seat is gone.
  const cancelledBookingIds: string[] = outcome.bookingIds
  notifyAfterResponse(async () => {
    for (const bid of cancelledBookingIds) await notifyGuestsOfCancel(bid, by === 'system' ? 'SYSTEM' : 'ORGANISER')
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
      const msg = cancellationMessage(n.kind === 'audience' ? { ...n, refund: refundByBooking.get(n.bookingId) } : n, ev, formatINR, by)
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

  return { ok: true, noop: false, counts: outcome.counts, refundsFailed }
}
