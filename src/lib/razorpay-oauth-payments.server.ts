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
 * called; a lost race or a second call does nothing. On failure the claim
 * is released so it can be retried.
 */
export async function refundOAuthBooking(p: {
  bookingId: string
  organiserId: string
  amountPaise: number
  reason: 'event_cancelled' | 'buyer_cancelled'
  fetcher?: Fetcher
}): Promise<{ refundId: string; amount: number } | null> {
  const payment = await prisma.payment.findUnique({ where: { bookingId: p.bookingId } })
  if (!payment || !payment.razorpayAccountId || !payment.razorpayPaymentId) return null
  if (p.amountPaise <= 0) return null
  const claim = await prisma.payment.updateMany({
    where: { bookingId: p.bookingId, refundStatus: null },
    data: { refundStatus: 'PENDING', refundedPaise: p.amountPaise },
  })
  if (claim.count === 0) return null
  try {
    const token = await getOrganiserRazorpayToken(p.organiserId)
    if (!token) throw new Error('Organiser Razorpay token unavailable')
    const r = await refundOAuthPayment(p.fetcher ?? realFetcher, token, {
      paymentId: payment.razorpayPaymentId,
      amountPaise: p.amountPaise,
      bookingId: p.bookingId,
      reason: p.reason,
    })
    await prisma.booking.update({ where: { id: p.bookingId }, data: { razorpayRefundId: r.refundId, refundAmount: r.amount / 100 } })
    return { refundId: r.refundId, amount: r.amount }
  } catch (err) {
    await prisma.payment.update({ where: { bookingId: p.bookingId }, data: { refundStatus: null, refundedPaise: null } })
    throw err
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
