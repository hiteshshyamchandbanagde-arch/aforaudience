// R2 / GEN-2612-014 part 2 - DB side of OAuth ticket payments. Pure logic +
// self-tests: src/lib/razorpay-oauth-payments.ts.
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { oauthMode } from '@/lib/razorpay-oauth'
import { getOrganiserRazorpayToken } from '@/lib/razorpay-oauth.server'
import {
  buildOAuthOrderBody,
  onlineFeePaise,
  createOAuthOrder,
  feeSplitDecision,
  fetchOAuthPayment,
  refundOAuthPayment,
  type CheckoutTotal,
  type Fetcher,
} from '@/lib/razorpay-oauth-payments'
import { refundCapJustReached, refundFailureData, refundRetryDecision, type RefundReason } from '@/lib/refund-owed'

export const realFetcher: Fetcher = (url, init) => fetch(url, init as RequestInit)

export type OrganiserConnection = { status: string; razorpayAccountId: string; publicToken: string | null } | null

/** The organiser's connection row for the current mode (test/live), or null. */
export async function getOrganiserConnection(organiserId: string, db: Pick<typeof prisma, 'organiserRazorpayConnection'> = prisma): Promise<OrganiserConnection> {
  const row = await db.organiserRazorpayConnection.findUnique({
    where: { organiserId_mode: { organiserId, mode: oauthMode() } },
    select: { status: true, razorpayAccountId: true, publicToken: true },
  })
  return row ?? null
}

export type OAuthOrderResult = { orderId: string; keyId: string; amount: number; currency: string }

/**
 * Creates the order on the organiser's account and the Payment row. Throws
 * on any failure (caller releases the seats).
 */
export async function createOAuthBookingOrder(p: {
  bookingId: string
  eventId: string
  organiserId: string
  totals: CheckoutTotal
  fetcher?: Fetcher
}): Promise<OAuthOrderResult> {
  const conn = await getOrganiserConnection(p.organiserId)
  if (!conn || conn.status !== 'CONNECTED' || !conn.publicToken) throw new Error('Organiser Razorpay account is not connected')
  const token = await getOrganiserRazorpayToken(p.organiserId)
  if (!token) throw new Error('Organiser Razorpay token unavailable')
  const decision = feeSplitDecision(isFlagOn('RAZORPAY_PLATFORM_FEE_SPLIT'), p.totals.feePaise)
  const body = buildOAuthOrderBody({ totals: p.totals, bookingId: p.bookingId, eventId: p.eventId, decision })
  const order = await createOAuthOrder(p.fetcher ?? realFetcher, token, body)
  await prisma.payment.create({
    data: {
      bookingId: p.bookingId,
      razorpayOrderId: order.orderId,
      amount: p.totals.totalPaise,
      currency: order.currency,
      status: 'CREATED',
      razorpayAccountId: conn.razorpayAccountId || null,
      platformFeePaise: p.totals.feePaise,
      platformFeeDue: decision.split ? 0 : decision.platformFeeDue,
      platformFeeSplit: decision.split,
    },
  })
  return { orderId: order.orderId, keyId: conn.publicToken, amount: p.totals.totalPaise, currency: order.currency }
}

/** Checkout `key` for an OAuth order: the organiser's public_token. */
export async function oauthCheckoutKey(organiserId: string): Promise<string | null> {
  const conn = await getOrganiserConnection(organiserId)
  return conn?.publicToken ?? null
}

/**
 * Server-side check that the payment really is captured on the organiser's
 * account for this order (authoritative; the signature alone is not enough
 * to confirm). Returns 'captured' | 'authorized' | 'mismatch' | 'other'.
 */
export async function checkOAuthCapture(p: { organiserId: string; paymentId: string; orderId: string; amount: number; fetcher?: Fetcher }): Promise<'captured' | 'authorized' | 'mismatch' | 'other'> {
  const token = await getOrganiserRazorpayToken(p.organiserId)
  if (!token) throw new Error('Organiser Razorpay token unavailable')
  const pay = await fetchOAuthPayment(p.fetcher ?? realFetcher, token, p.paymentId)
  if (pay.orderId !== p.orderId || pay.amount !== p.amount) return 'mismatch'
  if (pay.status === 'captured') return 'captured'
  if (pay.status === 'authorized') return 'authorized'
  return 'other'
}

/**
 * Refund an OAuth booking through the organiser's token. Idempotent: the
 * Payment row is claimed (refundStatus null -> PENDING) before Razorpay is
 * called; a lost race or a second call does nothing.
 *
 * R2 fix (22 Dec) - on failure the refund is NOT dropped: the row becomes
 * refundStatus FAILED with the owed amount, attempt count and Razorpay's
 * error (src/lib/refund-owed.ts), the organiser gets one push, and the
 * 15-min cron retries it hourly (retryOwedTicketRefunds). Still throws so
 * callers can report "pending".
 */
export async function refundOAuthBooking(p: {
  bookingId: string
  organiserId: string
  amountPaise: number
  reason: RefundReason
  fetcher?: Fetcher
  now?: Date
}): Promise<{ refundId: string; amount: number } | null> {
  const payment = await prisma.payment.findUnique({ where: { bookingId: p.bookingId } })
  if (!payment || !payment.razorpayAccountId || !payment.razorpayPaymentId) return null
  if (p.amountPaise <= 0) return null
  const now = p.now ?? new Date()
  const claim = await prisma.payment.updateMany({
    where: { bookingId: p.bookingId, refundStatus: null },
    data: { refundStatus: 'PENDING', refundOwedPaise: p.amountPaise, refundReason: p.reason, refundLastTriedAt: now },
  })
  if (claim.count === 0) return null
  try {
    const r = await attemptTicketRefund({ bookingId: p.bookingId, organiserId: p.organiserId, paymentId: payment.razorpayPaymentId, amountPaise: p.amountPaise, reason: p.reason, fetcher: p.fetcher })
    return r
  } catch (err) {
    await recordTicketRefundFailure({ paymentId: payment.id, bookingId: p.bookingId, organiserId: p.organiserId, owedPaise: p.amountPaise, prevAttempts: payment.refundAttempts ?? 0, reason: p.reason, error: err, now })
    throw err
  }
}

async function attemptTicketRefund(p: { bookingId: string; organiserId: string; paymentId: string; amountPaise: number; reason: RefundReason; fetcher?: Fetcher }): Promise<{ refundId: string; amount: number }> {
  const token = await getOrganiserRazorpayToken(p.organiserId)
  if (!token) throw new Error('Organiser Razorpay token unavailable')
  const r = await refundOAuthPayment(p.fetcher ?? realFetcher, token, {
    paymentId: p.paymentId,
    amountPaise: p.amountPaise,
    bookingId: p.bookingId,
    reason: p.reason,
  })
  await prisma.booking.update({ where: { id: p.bookingId }, data: { razorpayRefundId: r.refundId, refundAmount: r.amount / 100 } })
  return { refundId: r.refundId, amount: r.amount }
}

async function recordTicketRefundFailure(p: { paymentId: string; bookingId: string; organiserId: string; owedPaise: number; prevAttempts: number; reason: RefundReason; error: unknown; now: Date }): Promise<void> {
  const data = refundFailureData({ owedPaise: p.owedPaise, prevAttempts: p.prevAttempts, error: p.error, reason: p.reason, now: p.now })
  await prisma.payment.update({ where: { id: p.paymentId }, data })
  console.error('[refund-owed] ticket refund failed, kept as FAILED', { bookingId: p.bookingId, attempts: data.refundAttempts, error: data.refundLastError })
  if (data.refundAttempts === 1) {
    const { notifyOrganiserRefundPending } = await import('@/lib/refund-owed.server')
    await notifyOrganiserRefundPending(p.organiserId).catch((e: unknown) => console.error('[refund-owed] organiser push failed', e))
  }
  if (refundCapJustReached(data.refundAttempts)) {
    const { alertAdminRefundCap } = await import('@/lib/refund-owed.server')
    await alertAdminRefundCap({ kind: 'ticket', id: p.bookingId, owedPaise: p.owedPaise, lastError: data.refundLastError })
  }
}

/**
 * Cron retry of one FAILED ticket refund (claim FAILED -> PENDING first, so
 * two cron runs never double-refund). Success: booking -> REFUNDED with the
 * owed amount; failure: back to FAILED with attempts + 1.
 */
export async function retryTicketRefund(row: {
  id: string
  bookingId: string
  razorpayPaymentId: string | null
  refundOwedPaise: number | null
  refundedPaise: number | null
  refundAttempts: number
  refundLastTriedAt: Date | null
  refundReason: string | null
  refundStatus: string | null
  organiserId: string
}, now: Date, fetcher?: Fetcher): Promise<'refunded' | 'failed' | 'skipped'> {
  const d = refundRetryDecision(row, now)
  if (!d.retry || !row.razorpayPaymentId) return 'skipped'
  const claim = await prisma.payment.updateMany({
    where: { id: row.id, refundStatus: 'FAILED', refundAttempts: row.refundAttempts },
    data: { refundStatus: 'PENDING', refundLastTriedAt: now },
  })
  if (claim.count === 0) return 'skipped'
  const reason = (row.refundReason as RefundReason) || 'event_cancelled'
  try {
    const r = await attemptTicketRefund({ bookingId: row.bookingId, organiserId: row.organiserId, paymentId: row.razorpayPaymentId, amountPaise: d.amountPaise, reason, fetcher })
    const totalRupees = ((row.refundedPaise ?? 0) + r.amount) / 100
    await prisma.booking.updateMany({ where: { id: row.bookingId, status: { in: ['CANCELLED', 'REFUNDED'] } }, data: { status: 'REFUNDED', refundAmount: totalRupees } })
    await prisma.payment.update({ where: { id: row.id }, data: { refundLastError: null } })
    return 'refunded'
  } catch (err) {
    await recordTicketRefundFailure({ paymentId: row.id, bookingId: row.bookingId, organiserId: row.organiserId, owedPaise: row.refundOwedPaise ?? d.amountPaise, prevAttempts: row.refundAttempts, reason, error: err, now })
    return 'failed'
  }
}

/**
 * Event create/edit: may this organiser pick ONLINE without the old
 * paid-bookings switch? Only with FLAG_RAZORPAY_CONNECT ON and a CONNECTED
 * account. Callers ask only when ONLINE was explicitly requested, so a
 * priced event with no mode still defaults exactly as before.
 */
export async function oauthOnlineModeAllowed(organiserId: string): Promise<boolean> {
  if (!isFlagOn('RAZORPAY_CONNECT')) return false
  const conn = await getOrganiserConnection(organiserId)
  return conn?.status === 'CONNECTED' && Boolean(conn.publicToken)
}

/**
 * Event page / seat sheet: the flat buyer fee (rupees) when this event takes
 * the OAuth path (flag ON, mode ONLINE, organiser CONNECTED), else null -
 * null means every page renders exactly as before.
 */
export async function oauthCheckoutFeeRupees(event: { paymentMode: string | null; organiserId: string }): Promise<number | null> {
  if (event.paymentMode !== 'ONLINE') return null
  if (!(await oauthOnlineModeAllowed(event.organiserId))) return null
  const { getPlatformSettings } = await import('@/lib/platform-settings')
  return onlineFeePaise(await getPlatformSettings()) / 100
}
