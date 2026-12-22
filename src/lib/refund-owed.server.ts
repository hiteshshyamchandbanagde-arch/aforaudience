// R2 fix (22 Dec 2026) - DB side of owed Razorpay OAuth refunds: cron
// retry pass, webhook appliers for ticket payments, banner totals, pushes
// and the admin alert at the retry cap. Pure rules + self-tests:
// src/lib/refund-owed.ts / scripts/refund-owed.test.ts.
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { sendPushToRole, sendPushToUser } from '@/lib/push'
import { formatINR } from '@/lib/money-display'
import {
  REFUND_MAX_ATTEMPTS,
  REFUND_RETRY_GAP_MS,
  applyRefundProcessed,
  pendingRefundSummary,
} from '@/lib/refund-owed'
import type { Fetcher } from '@/lib/razorpay-oauth-payments'


/** Banner / push copy (English; the banner itself reads the dictionary). */
export function refundPendingPushCopy(count: number, paise: number): { title: string; body: string } {
  return {
    title: 'Refunds waiting',
    body: `${formatINR(paise / 100)} in refunds to ${count} buyer(s) is waiting. Your Razorpay balance is too low to pay it. Add funds in your Razorpay dashboard - we retry automatically every hour.`,
  }
}

// ---------------------------------------------------------------------------
// Banner totals
// ---------------------------------------------------------------------------

/** FAILED (owed) ticket refunds on this organiser's events. */
export async function organiserPendingRefunds(organiserId: string): Promise<{ count: number; paise: number }> {
  if (!isFlagOn('RAZORPAY_CONNECT')) return { count: 0, paise: 0 }
  const rows = await prisma.payment.findMany({
    where: { refundStatus: 'FAILED', razorpayAccountId: { not: null }, booking: { event: { organiserId } } },
    select: { refundOwedPaise: true, refundedPaise: true },
  })
  return pendingRefundSummary(rows)
}

/** FAILED (owed) venue refunds from this venue owner's account. */
export async function ownerPendingRefunds(venueOwnerId: string): Promise<{ count: number; paise: number }> {
  if (!isFlagOn('RAZORPAY_CONNECT')) return { count: 0, paise: 0 }
  const rows = await prisma.venueBooking.findMany({
    where: { onlineRefundStatus: 'FAILED', venue: { ownerId: venueOwnerId } },
    select: { onlineRefundOwedPaise: true, onlineRefundedPaise: true },
  })
  return pendingRefundSummary(rows.map((r) => ({ refundOwedPaise: r.onlineRefundOwedPaise, refundedPaise: r.onlineRefundedPaise })))
}

/** Event-cancel response: refunds of this event still owed. */
export async function eventPendingRefunds(eventId: string): Promise<{ count: number; paise: number }> {
  const [tickets, venue] = await Promise.all([
    prisma.payment.findMany({
      where: { refundStatus: 'FAILED', razorpayAccountId: { not: null }, booking: { eventId } },
      select: { refundOwedPaise: true, refundedPaise: true },
    }),
    prisma.venueBooking.findMany({
      where: { onlineRefundStatus: 'FAILED', eventId },
      select: { onlineRefundOwedPaise: true, onlineRefundedPaise: true },
    }),
  ])
  return pendingRefundSummary([
    ...tickets,
    ...venue.map((r) => ({ refundOwedPaise: r.onlineRefundOwedPaise, refundedPaise: r.onlineRefundedPaise })),
  ])
}

// ---------------------------------------------------------------------------
// Pushes + admin alert
// ---------------------------------------------------------------------------

/** One push on a booking's first failure. */
export async function notifyOrganiserRefundPending(organiserId: string): Promise<void> {
  const org = await prisma.organiser.findUnique({ where: { id: organiserId }, select: { userId: true } })
  if (!org) return
  const s = await organiserPendingRefunds(organiserId)
  if (s.count === 0) return
  await sendPushToUser(org.userId, { ...refundPendingPushCopy(s.count, s.paise), url: '/dashboard' })
}

export async function notifyOwnerRefundPending(venueBookingId: string): Promise<void> {
  const vb = await prisma.venueBooking.findUnique({ where: { id: venueBookingId }, select: { venue: { select: { ownerId: true, owner: { select: { userId: true } } } } } })
  if (!vb) return
  const s = await ownerPendingRefunds(vb.venue.ownerId)
  if (s.count === 0) return
  await sendPushToUser(vb.venue.owner.userId, { ...refundPendingPushCopy(s.count, s.paise), url: '/dashboard/venue/bookings' })
}

/** Retry cap reached: audit log + push to admins so a human can act. */
export async function alertAdminRefundCap(p: { kind: 'ticket' | 'venue' | 'artist'; id: string; owedPaise: number; lastError: string }): Promise<void> {
  console.error('[audit] refund-retry-cap-reached', JSON.stringify({ kind: p.kind, id: p.id, owedPaise: p.owedPaise, attempts: REFUND_MAX_ATTEMPTS, lastError: p.lastError }))
  try {
    await sendPushToRole('ADMIN', {
      title: 'Refund stuck - needs a human',
      body: `${formatINR(p.owedPaise / 100)} ${p.kind} refund (${p.id}) failed ${REFUND_MAX_ATTEMPTS} times. Last error: ${p.lastError}`.slice(0, 240),
      url: '/admin',
    })
  } catch (err) {
    console.error('[refund-owed] admin push failed', err)
  }
}

// ---------------------------------------------------------------------------
// Cron retry pass (15-min cron; each row at most hourly)
// ---------------------------------------------------------------------------

const RETRY_BATCH = 25

export async function retryOwedRefunds(now: Date = new Date(), fetcher?: Fetcher): Promise<{ tickets: Record<string, number>; venue: Record<string, number>; artist?: Record<string, number> }> {
  const out = { tickets: {} as Record<string, number>, venue: {} as Record<string, number>, artist: {} as Record<string, number> }
  if (!isFlagOn('RAZORPAY_CONNECT')) return out
  const before = new Date(now.getTime() - REFUND_RETRY_GAP_MS)
  const { retryTicketRefund } = await import('@/lib/razorpay-oauth-payments.server')
  const { retryVenueRefund } = await import('@/lib/venue-online-pay.server')

  const payments = await prisma.payment.findMany({
    where: { refundStatus: 'FAILED', razorpayAccountId: { not: null }, refundAttempts: { lt: REFUND_MAX_ATTEMPTS }, OR: [{ refundLastTriedAt: null }, { refundLastTriedAt: { lt: before } }] },
    orderBy: { refundLastTriedAt: 'asc' },
    take: RETRY_BATCH,
    select: {
      id: true, bookingId: true, razorpayPaymentId: true, refundStatus: true, refundOwedPaise: true, refundedPaise: true,
      refundAttempts: true, refundLastTriedAt: true, refundReason: true,
      booking: { select: { event: { select: { organiserId: true } } } },
    },
  })
  for (const p of payments) {
    const organiserId = p.booking?.event?.organiserId
    if (!organiserId) continue
    const r = await retryTicketRefund({ ...p, organiserId }, now, fetcher).catch((err: unknown) => {
      console.error('[refund-owed] ticket retry error', { paymentId: p.id }, err)
      return 'failed' as const
    })
    out.tickets[r] = (out.tickets[r] ?? 0) + 1
  }

  const venues = await prisma.venueBooking.findMany({
    where: { onlineRefundStatus: 'FAILED', onlineRefundAttempts: { lt: REFUND_MAX_ATTEMPTS }, OR: [{ onlineRefundLastTriedAt: null }, { onlineRefundLastTriedAt: { lt: before } }] },
    orderBy: { onlineRefundLastTriedAt: 'asc' },
    take: RETRY_BATCH,
    select: {
      id: true, onlinePaymentId: true, onlineRefundStatus: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true,
      onlineRefundAttempts: true, onlineRefundLastTriedAt: true, onlineRefundReason: true,
    },
  })
  for (const v of venues) {
    const r = await retryVenueRefund(v, now, fetcher).catch((err: unknown) => {
      console.error('[refund-owed] venue retry error', { venueBookingId: v.id }, err)
      return 'failed' as const
    })
    out.venue[r] = (out.venue[r] ?? 0) + 1
  }

  // R4 / GEN-2612-025 - online-paid artist buy-ins / fees owed back.
  const { retryArtistRefund } = await import('@/lib/artist-online-pay.server')
  const artistRows = await prisma.performance.findMany({
    where: { onlineRefundStatus: 'FAILED', onlineRefundAttempts: { lt: REFUND_MAX_ATTEMPTS }, OR: [{ onlineRefundLastTriedAt: null }, { onlineRefundLastTriedAt: { lt: before } }] },
    orderBy: { onlineRefundLastTriedAt: 'asc' },
    take: RETRY_BATCH,
    select: {
      id: true, onlinePaymentId: true, onlineRefundStatus: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true,
      onlineRefundAttempts: true, onlineRefundLastTriedAt: true, onlineRefundReason: true,
    },
  })
  for (const a of artistRows) {
    const r = await retryArtistRefund(a, now, fetcher).catch((err: unknown) => {
      console.error('[refund-owed] artist retry error', { performanceId: a.id }, err)
      return 'failed' as const
    })
    out.artist[r] = (out.artist[r] ?? 0) + 1
  }
  return out
}

// ---------------------------------------------------------------------------
// Webhook appliers (ticket payments)
// ---------------------------------------------------------------------------

/**
 * refund.processed for a ticket Payment (AFA-started or from the Razorpay
 * dashboard): add it up, PROCESSED when refunded >= owed, then the booking
 * -> REFUNDED with refundAmount. Idempotent per refund id.
 */
export async function applyTicketRefundProcessed(
  payment: { id: string; bookingId: string; refundStatus: string | null; refundOwedPaise: number | null; refundedPaise: number | null; refundProcessedId: string | null },
  refund: { refundId: string; amount: number; paymentAmountRefunded?: number | null },
): Promise<'processed' | 'partial' | 'unchanged'> {
  const r = applyRefundProcessed(
    { refundStatus: payment.refundStatus, refundOwedPaise: payment.refundOwedPaise, refundedPaise: payment.refundedPaise, lastRefundId: payment.refundProcessedId },
    refund,
  )
  if (!r.changed) return 'unchanged'
  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      refundStatus: r.refundStatus,
      refundedPaise: r.refundedPaise,
      refundProcessedId: r.refundId,
      refundOwedPaise: payment.refundOwedPaise ?? r.owedPaise,
      ...(r.processed ? { refundLastError: null } : {}),
    },
  })
  if (!r.processed) return 'partial'
  await prisma.booking.updateMany({
    where: { id: payment.bookingId, status: { in: ['CANCELLED', 'REFUNDED'] } },
    data: { status: 'REFUNDED', refundAmount: r.refundedPaise / 100 },
  })
  await prisma.booking.updateMany({ where: { id: payment.bookingId, razorpayRefundId: null }, data: { razorpayRefundId: r.refundId } })
  return 'processed'
}

/** refund.failed after Razorpay accepted it: FAILED so the cron retries. */
export async function applyTicketRefundFailed(paymentId: string, refundId: string): Promise<boolean> {
  const res = await prisma.payment.updateMany({
    where: { id: paymentId, refundStatus: 'PENDING' },
    data: { refundStatus: 'FAILED', refundLastError: `refund ${refundId} failed at Razorpay`.slice(0, 500) },
  })
  if (res.count > 0) {
    await prisma.booking.updateMany({ where: { payment: { id: paymentId }, status: 'REFUNDED' }, data: { status: 'CANCELLED' } })
  }
  return res.count > 0
}
