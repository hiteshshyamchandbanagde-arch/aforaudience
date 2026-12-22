// R3 / GEN-2612-024 - DB side of venue bookings "Pay online" into the venue
// owner's connected Razorpay account. Pure rules + self-tests live in
// src/lib/venue-online-pay.ts. Reuses R1 (tokens, refresh) and R2 (Razorpay
// API calls) with the venue owner's connection row instead of the organiser's.
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { encryptToken } from '@/lib/token-crypto'
import { getValidAccessToken, oauthMode, type ConnectionStore, type TokenSet } from '@/lib/razorpay-oauth'
import { tokenCodec, type ConnectionView } from '@/lib/razorpay-oauth.server'
import { call, createOAuthOrder, fetchOAuthPayment, type Fetcher } from '@/lib/razorpay-oauth-payments'
import { realFetcher } from '@/lib/razorpay-oauth-payments.server'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { publicName } from '@/lib/public-name'
import {
  buildVenueOrderBody,
  captureOutcome,
  paidOnlineOrganiserPush,
  paidOnlineOwnerPush,
  payOnlineDecision,
  venueRefundDecision,
  venueRefundPush,
  type OwnerConnection,
  type PayOnlineDecision,
  type RefundTrigger,
} from '@/lib/venue-online-pay'

// ---------------------------------------------------------------------------
// Venue owner's connection (same table as R1, keyed by venueOwnerId)
// ---------------------------------------------------------------------------

export const prismaOwnerConnectionStore: ConnectionStore = {
  find: (venueOwnerId, mode) =>
    prisma.organiserRazorpayConnection.findUnique({ where: { venueOwnerId_mode: { venueOwnerId, mode } } }),
  update: async (id, data) => {
    await prisma.organiserRazorpayConnection.update({ where: { id }, data })
  },
}

/** A valid access token for the venue owner (refreshed if < 5 min left), or null. */
export function getOwnerRazorpayToken(venueOwnerId: string): Promise<string | null> {
  return getValidAccessToken(venueOwnerId, { store: prismaOwnerConnectionStore, codec: tokenCodec })
}

/** Saves (or replaces) the venue owner's connection for the current mode. */
export async function saveOwnerConnection(venueOwnerId: string, tokens: TokenSet): Promise<void> {
  const mode = oauthMode()
  const data = {
    razorpayAccountId: tokens.razorpayAccountId ?? '',
    accessTokenEnc: encryptToken(tokens.accessToken),
    refreshTokenEnc: tokens.refreshToken ? encryptToken(tokens.refreshToken) : null,
    publicToken: tokens.publicToken,
    tokenExpiresAt: tokens.expiresAt,
    scope: tokens.scope,
    status: 'CONNECTED',
    connectedAt: new Date(),
    revokedAt: null,
  }
  await prisma.organiserRazorpayConnection.upsert({
    where: { venueOwnerId_mode: { venueOwnerId, mode } },
    create: { venueOwnerId, mode, ...data },
    update: data,
  })
}

/** What the venue owner's card shows. A revoked row reads as not connected. */
export async function getOwnerConnectionView(venueOwnerId: string): Promise<ConnectionView> {
  const mode = oauthMode()
  const row = await prisma.organiserRazorpayConnection.findUnique({ where: { venueOwnerId_mode: { venueOwnerId, mode } } })
  if (!row || row.status === 'REVOKED') return { status: 'NOT_CONNECTED', accountId: null, mode }
  return { status: row.status === 'NEEDS_RECONNECT' ? 'NEEDS_RECONNECT' : 'CONNECTED', accountId: row.razorpayAccountId || null, mode }
}

export async function getOwnerConnection(venueOwnerId: string): Promise<OwnerConnection> {
  const row = await prisma.organiserRazorpayConnection.findUnique({
    where: { venueOwnerId_mode: { venueOwnerId, mode: oauthMode() } },
    select: { status: true, razorpayAccountId: true, publicToken: true },
  })
  return row ?? null
}

/** Connections for many owners at once (list pages). Map venueOwnerId -> connection. */
export async function getOwnerConnections(venueOwnerIds: string[]): Promise<Map<string, OwnerConnection>> {
  const out = new Map<string, OwnerConnection>()
  if (venueOwnerIds.length === 0) return out
  const rows = await prisma.organiserRazorpayConnection.findMany({
    where: { venueOwnerId: { in: [...new Set(venueOwnerIds)] }, mode: oauthMode() },
    select: { venueOwnerId: true, status: true, razorpayAccountId: true, publicToken: true },
  })
  for (const r of rows) if (r.venueOwnerId) out.set(r.venueOwnerId, { status: r.status, razorpayAccountId: r.razorpayAccountId, publicToken: r.publicToken })
  return out
}

// ---------------------------------------------------------------------------
// Pay online
// ---------------------------------------------------------------------------

export type VenueBookingForPay = {
  id: string
  eventId: string | null
  status: string
  directPayStatus: string | null
  expiresAt: Date | null
  amount: number
  onlinePaidAt: Date | null
  venue: { ownerId: string }
}

/** Flag × connection × state for one booking (loads the owner's connection). */
export async function payOnlineFor(b: VenueBookingForPay): Promise<PayOnlineDecision> {
  const flagOn = isFlagOn('RAZORPAY_CONNECT')
  if (!flagOn) return { ok: false, reason: 'flag_off' }
  return payOnlineDecision({ flagOn, connection: await getOwnerConnection(b.venue.ownerId), booking: b })
}

export type VenueOrderResult = { orderId: string; keyId: string; amount: number; currency: string }

/**
 * Creates (or re-uses) the order on the owner's account for this booking's
 * stored total. Re-uses an existing order for the same amount so a second
 * tap does not open a second order. Throws on any failure.
 */
export async function createVenueOrder(b: VenueBookingForPay, fetcher: Fetcher = realFetcher): Promise<VenueOrderResult> {
  const decision = await payOnlineFor(b)
  if (!decision.ok) throw Object.assign(new Error(`pay online not allowed: ${decision.reason}`), { code: decision.reason })
  const conn = await getOwnerConnection(b.venue.ownerId)
  const keyId = conn?.publicToken
  if (!keyId) throw Object.assign(new Error('owner not connected'), { code: 'not_connected' })
  const existing = await prisma.venueBooking.findUnique({ where: { id: b.id }, select: { onlineOrderId: true, onlineAmountPaise: true, onlineAccountId: true } })
  if (existing?.onlineOrderId && existing.onlineAmountPaise === decision.amountPaise && existing.onlineAccountId === conn.razorpayAccountId) {
    return { orderId: existing.onlineOrderId, keyId, amount: decision.amountPaise, currency: 'INR' }
  }
  const token = await getOwnerRazorpayToken(b.venue.ownerId)
  if (!token) throw Object.assign(new Error('owner token unavailable'), { code: 'not_connected' })
  const order = await createOAuthOrder(fetcher, token, buildVenueOrderBody({ venueBookingId: b.id, amountPaise: decision.amountPaise, eventId: b.eventId }))
  await prisma.venueBooking.update({
    where: { id: b.id },
    data: { onlineOrderId: order.orderId, onlineAmountPaise: decision.amountPaise, onlineAccountId: conn.razorpayAccountId },
  })
  return { orderId: order.orderId, keyId, amount: decision.amountPaise, currency: order.currency }
}

/** Server-side check on the owner's account that the payment is captured for this order + amount. */
export async function checkVenueCapture(p: { venueOwnerId: string; paymentId: string; orderId: string; amount: number; fetcher?: Fetcher }): Promise<'captured' | 'authorized' | 'mismatch' | 'other'> {
  const token = await getOwnerRazorpayToken(p.venueOwnerId)
  if (!token) throw new Error('Owner Razorpay token unavailable')
  const pay = await fetchOAuthPayment(p.fetcher ?? realFetcher, token, p.paymentId)
  if (pay.orderId !== p.orderId || pay.amount !== p.amount) return 'mismatch'
  if (pay.status === 'captured') return 'captured'
  if (pay.status === 'authorized') return 'authorized'
  return 'other'
}

/**
 * A verified capture (checkout confirm or webhook). Idempotent:
 *  - waiting -> CONFIRMED (same end state as the owner's "Confirm payment
 *    received"), event PENDING_APPROVAL -> APPROVED, pushes to both sides;
 *  - same payment again -> nothing;
 *  - booking already cancelled/expired (or confirmed another way) -> full refund.
 * Returns what happened.
 */
export async function applyVenueCapture(venueBookingId: string, capture: { paymentId: string; amount: number }): Promise<'confirmed' | 'already' | 'refunded' | 'mismatch' | 'conflict' | 'unknown'> {
  const b = await prisma.venueBooking.findUnique({
    where: { id: venueBookingId },
    include: {
      venue: { select: { name: true, ownerId: true, owner: { select: { userId: true } } } },
      organiser: { select: { userId: true, orgName: true, user: { select: { name: true, displayName: true } } } },
    },
  })
  if (!b || !b.onlineOrderId) return 'unknown'
  const outcome = captureOutcome(b, capture)
  if (outcome === 'already') return 'already'
  if (outcome === 'mismatch') {
    console.error('[venue-online-pay] capture amount mismatch', { venueBookingId, amount: capture.amount, expected: b.onlineAmountPaise })
    return 'mismatch'
  }
  const now = new Date()
  if (outcome === 'refund') {
    // Money landed on a booking that no longer wants it: record it, then give it back in full.
    await prisma.venueBooking.updateMany({ where: { id: b.id, onlinePaymentId: null }, data: { onlinePaymentId: capture.paymentId, onlinePaidAt: now } })
    await refundVenueBooking(b.id, 'captured_after_cancel')
    return 'refunded'
  }
  // The slot is only really taken now: same overlap rule as the owner's confirm.
  const conflicting = await prisma.venueBooking.findFirst({
    where: { venueId: b.venueId, status: 'CONFIRMED', id: { not: b.id }, fromDate: { lte: b.toDate }, toDate: { gte: b.fromDate } },
    select: { id: true },
  })
  if (conflicting) {
    await prisma.venueBooking.updateMany({ where: { id: b.id, onlinePaymentId: null }, data: { onlinePaymentId: capture.paymentId, onlinePaidAt: now } })
    await refundVenueBooking(b.id, 'captured_after_cancel')
    return 'conflict'
  }
  const flip = await prisma.venueBooking.updateMany({
    where: { id: b.id, directPayStatus: { in: ['AWAITING_PAYMENT', 'PAID_MARKED'] }, onlinePaymentId: null },
    data: { status: 'CONFIRMED', directPayStatus: 'CONFIRMED', confirmedAt: now, onlinePaymentId: capture.paymentId, onlinePaidAt: now, paidMarkedAt: b.paidMarkedAt ?? now },
  })
  if (flip.count === 0) return 'already'
  if (b.eventId) {
    await prisma.event.updateMany({ where: { id: b.eventId, status: 'PENDING_APPROVAL' }, data: { status: 'APPROVED' } })
  }
  const orgName = b.organiser.orgName || publicName(b.organiser.user, 'The organiser')
  notifyAfterResponse(async () => {
    await sendPushToUser(b.organiser.userId, { ...paidOnlineOrganiserPush(b.venue.name, b.amount), url: '/dashboard/venue-requests' })
    if (b.venue.owner.userId !== b.organiser.userId) {
      await sendPushToUser(b.venue.owner.userId, { ...paidOnlineOwnerPush(orgName, b.venue.name, b.amount), url: '/dashboard/venue/bookings' })
    }
  }, 'venue-online-paid')
  return 'confirmed'
}

// ---------------------------------------------------------------------------
// Refunds (owner's account, full amount, idempotent)
// ---------------------------------------------------------------------------

/**
 * Full refund of an online-paid venue booking from the owner's account.
 * Claims the row first (onlineRefundStatus null -> PENDING) so a double
 * tap / replay refunds once; on failure the claim is released (retryable).
 * Returns null when there is nothing to refund.
 */
export async function refundVenueBooking(venueBookingId: string, trigger: RefundTrigger, fetcher: Fetcher = realFetcher): Promise<{ refundId: string; amount: number } | null> {
  const b = await prisma.venueBooking.findUnique({
    where: { id: venueBookingId },
    select: {
      id: true, onlinePaymentId: true, onlineAmountPaise: true, onlineRefundStatus: true,
      organiser: { select: { userId: true } },
      venue: { select: { name: true, ownerId: true, owner: { select: { userId: true } } } },
    },
  })
  if (!b) return null
  const d = venueRefundDecision(b, trigger)
  if (!d.refund) return null
  const claim = await prisma.venueBooking.updateMany({
    where: { id: b.id, onlineRefundStatus: null },
    data: { onlineRefundStatus: 'PENDING', onlineRefundedPaise: d.amountPaise },
  })
  if (claim.count === 0) return null
  try {
    const token = await getOwnerRazorpayToken(b.venue.ownerId)
    if (!token) throw new Error('Owner Razorpay token unavailable')
    const r = await call(fetcher, token, 'POST', `/payments/${encodeURIComponent(b.onlinePaymentId as string)}/refund`, {
      amount: d.amountPaise,
      speed: 'normal',
      receipt: `vbr_${b.id}`.slice(0, 40),
      notes: { venueBookingId: b.id, reason: trigger },
    })
    const refundId = String(r?.id ?? '')
    await prisma.venueBooking.update({ where: { id: b.id }, data: { onlineRefundId: refundId || null } })
    const push = { ...venueRefundPush(b.venue.name, d.amountPaise) }
    notifyAfterResponse(async () => {
      await sendPushToUser(b.organiser.userId, { ...push, url: '/dashboard/venue-requests' })
      if (b.venue.owner.userId !== b.organiser.userId) await sendPushToUser(b.venue.owner.userId, { ...push, url: '/dashboard/venue/bookings' })
    }, 'venue-online-refund')
    return { refundId, amount: Number(r?.amount ?? d.amountPaise) }
  } catch (err) {
    await prisma.venueBooking.update({ where: { id: b.id }, data: { onlineRefundStatus: null, onlineRefundedPaise: null } })
    throw err
  }
}

/** Webhook refund.processed: record it; the direct refund line reads RECEIVED. */
export async function markVenueRefundProcessed(venueBookingId: string, refund: { refundId: string; amount: number }): Promise<void> {
  const now = new Date()
  await prisma.venueBooking.update({
    where: { id: venueBookingId },
    data: { onlineRefundStatus: 'PROCESSED', onlineRefundedPaise: refund.amount, onlineRefundId: refund.refundId },
  })
  await prisma.venueBooking.updateMany({
    where: { id: venueBookingId, directRefundStatus: { in: ['DUE', 'AS_AGREED'] } },
    data: { directRefundStatus: 'RECEIVED', refundReceivedAt: now },
  })
}
