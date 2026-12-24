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
import { findVenueSlotConflict } from '@/lib/venue-slot.server'
import { slotConflictRefundPush } from '@/lib/venue-slot'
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
import { applyRefundProcessed, refundCapJustReached, refundFailureData, refundRetryDecision, type RefundReason } from '@/lib/refund-owed'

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
  // B1 (23 Dec) - real slot (event start/end, past midnight), not dates only.
  const conflicting = await findVenueSlotConflict(b)
  if (conflicting) {
    // The slot is gone: record the payment, close the booking (no pay step
    // can be offered on it again), refund in full with reason slot_conflict.
    await prisma.venueBooking.updateMany({
      where: { id: b.id, onlinePaymentId: null },
      data: { onlinePaymentId: capture.paymentId, onlinePaidAt: now, status: 'CANCELLED', directPayStatus: 'CANCELLED', cancelledAt: now, directRefundStatus: 'DUE' },
    })
    if (b.eventId) await prisma.event.updateMany({ where: { id: b.eventId, status: 'PENDING_APPROVAL' }, data: { status: 'DRAFT' } })
    await refundVenueBooking(b.id, 'slot_conflict')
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
 * tap / replay refunds once. Returns null when there is nothing to refund.
 *
 * R2 fix (22 Dec) - on failure the refund stays owed: onlineRefundStatus
 * FAILED + owed amount / attempts / Razorpay error; the owner gets one push
 * and the 15-min cron retries hourly (retryVenueRefund). Still throws.
 */
export async function refundVenueBooking(venueBookingId: string, trigger: RefundTrigger, fetcher: Fetcher = realFetcher, now: Date = new Date()): Promise<{ refundId: string; amount: number } | null> {
  const b = await prisma.venueBooking.findUnique({
    where: { id: venueBookingId },
    select: { id: true, fromDate: true, onlinePaymentId: true, onlineAmountPaise: true, onlineRefundStatus: true, onlineRefundAttempts: true },
  })
  if (!b) return null
  // One 7-day rule (24 Dec 2026) - an organiser cancel inside 7 days refunds nothing.
  const d = venueRefundDecision(b, trigger, { showDate: b.fromDate, now })
  if (!d.refund) return null
  const claim = await prisma.venueBooking.updateMany({
    where: { id: b.id, onlineRefundStatus: null },
    data: { onlineRefundStatus: 'PENDING', onlineRefundOwedPaise: d.amountPaise, onlineRefundReason: trigger, onlineRefundLastTriedAt: now },
  })
  if (claim.count === 0) return null
  try {
    return await attemptVenueRefund(b.id, b.onlinePaymentId as string, d.amountPaise, trigger, fetcher)
  } catch (err) {
    await recordVenueRefundFailure(b.id, d.amountPaise, b.onlineRefundAttempts ?? 0, trigger, err, now)
    throw err
  }
}

async function attemptVenueRefund(venueBookingId: string, paymentId: string, amountPaise: number, trigger: string, fetcher: Fetcher): Promise<{ refundId: string; amount: number }> {
  const b = await prisma.venueBooking.findUniqueOrThrow({
    where: { id: venueBookingId },
    select: { id: true, organiser: { select: { userId: true } }, venue: { select: { name: true, ownerId: true, owner: { select: { userId: true } } } } },
  })
  const token = await getOwnerRazorpayToken(b.venue.ownerId)
  if (!token) throw new Error('Owner Razorpay token unavailable')
  const r = await call(fetcher, token, 'POST', `/payments/${encodeURIComponent(paymentId)}/refund`, {
    amount: amountPaise,
    speed: 'normal',
    receipt: `vbr_${b.id}`.slice(0, 40),
    notes: { venueBookingId: b.id, reason: trigger },
  })
  const refundId = String(r?.id ?? '')
  await prisma.venueBooking.update({ where: { id: b.id }, data: { onlineRefundId: refundId || null, onlineRefundLastError: null } })
  const push = trigger === 'slot_conflict' ? slotConflictRefundPush(b.venue.name, amountPaise) : { ...venueRefundPush(b.venue.name, amountPaise) }
  notifyAfterResponse(async () => {
    await sendPushToUser(b.organiser.userId, { ...push, url: '/dashboard/venue-requests' })
    if (b.venue.owner.userId !== b.organiser.userId) await sendPushToUser(b.venue.owner.userId, { ...push, url: '/dashboard/venue/bookings' })
  }, 'venue-online-refund')
  return { refundId, amount: Number(r?.amount ?? amountPaise) }
}

async function recordVenueRefundFailure(venueBookingId: string, owedPaise: number, prevAttempts: number, trigger: string, error: unknown, now: Date): Promise<void> {
  const f = refundFailureData({ owedPaise, prevAttempts, error, reason: trigger as RefundReason, now })
  await prisma.venueBooking.update({
    where: { id: venueBookingId },
    data: {
      onlineRefundStatus: f.refundStatus,
      onlineRefundOwedPaise: f.refundOwedPaise,
      onlineRefundAttempts: f.refundAttempts,
      onlineRefundLastError: f.refundLastError,
      onlineRefundLastTriedAt: f.refundLastTriedAt,
      onlineRefundReason: trigger,
    },
  })
  console.error('[refund-owed] venue refund failed, kept as FAILED', { venueBookingId, attempts: f.refundAttempts, error: f.refundLastError })
  const { notifyOwnerRefundPending, alertAdminRefundCap } = await import('@/lib/refund-owed.server')
  if (f.refundAttempts === 1) await notifyOwnerRefundPending(venueBookingId).catch((e: unknown) => console.error('[refund-owed] owner push failed', e))
  if (refundCapJustReached(f.refundAttempts)) await alertAdminRefundCap({ kind: 'venue', id: venueBookingId, owedPaise, lastError: f.refundLastError })
}

/** Cron retry of one FAILED venue refund (claim FAILED -> PENDING first). */
export async function retryVenueRefund(row: {
  id: string
  onlinePaymentId: string | null
  onlineRefundStatus: string | null
  onlineRefundOwedPaise: number | null
  onlineRefundedPaise: number | null
  onlineRefundAttempts: number
  onlineRefundLastTriedAt: Date | null
  onlineRefundReason: string | null
}, now: Date, fetcher: Fetcher = realFetcher): Promise<'refunded' | 'failed' | 'skipped'> {
  const d = refundRetryDecision({
    refundStatus: row.onlineRefundStatus, refundOwedPaise: row.onlineRefundOwedPaise, refundedPaise: row.onlineRefundedPaise,
    refundAttempts: row.onlineRefundAttempts, refundLastTriedAt: row.onlineRefundLastTriedAt,
  }, now)
  if (!d.retry || !row.onlinePaymentId) return 'skipped'
  const claim = await prisma.venueBooking.updateMany({
    where: { id: row.id, onlineRefundStatus: 'FAILED', onlineRefundAttempts: row.onlineRefundAttempts },
    data: { onlineRefundStatus: 'PENDING', onlineRefundLastTriedAt: now },
  })
  if (claim.count === 0) return 'skipped'
  const trigger = row.onlineRefundReason || 'event_cancelled'
  try {
    await attemptVenueRefund(row.id, row.onlinePaymentId, d.amountPaise, trigger, fetcher)
    return 'refunded'
  } catch (err) {
    await recordVenueRefundFailure(row.id, row.onlineRefundOwedPaise ?? d.amountPaise, row.onlineRefundAttempts, trigger, err, now)
    return 'failed'
  }
}

/**
 * Webhook refund.processed (also a refund started on the Razorpay
 * dashboard): add it up (idempotent per refund id); PROCESSED once
 * refunded >= owed, then the direct refund line reads RECEIVED.
 */
export async function markVenueRefundProcessed(venueBookingId: string, refund: { refundId: string; amount: number; paymentAmountRefunded?: number | null }): Promise<'processed' | 'partial' | 'unchanged'> {
  const now = new Date()
  const b = await prisma.venueBooking.findUnique({
    where: { id: venueBookingId },
    select: { onlineRefundStatus: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true, onlineRefundProcessedId: true },
  })
  if (!b) return 'unchanged'
  const r = applyRefundProcessed(
    { refundStatus: b.onlineRefundStatus, refundOwedPaise: b.onlineRefundOwedPaise, refundedPaise: b.onlineRefundedPaise, lastRefundId: b.onlineRefundProcessedId },
    refund,
  )
  if (!r.changed) return 'unchanged'
  await prisma.venueBooking.update({
    where: { id: venueBookingId },
    data: {
      onlineRefundStatus: r.refundStatus,
      onlineRefundedPaise: r.refundedPaise,
      onlineRefundProcessedId: r.refundId,
      onlineRefundOwedPaise: b.onlineRefundOwedPaise ?? r.owedPaise,
      ...(r.processed ? { onlineRefundId: r.refundId, onlineRefundLastError: null } : {}),
    },
  })
  if (!r.processed) return 'partial'
  await prisma.venueBooking.updateMany({
    where: { id: venueBookingId, directRefundStatus: { in: ['DUE', 'AS_AGREED'] } },
    data: { directRefundStatus: 'RECEIVED', refundReceivedAt: now },
  })
  return 'processed'
}

/** Webhook refund.failed after Razorpay accepted it: FAILED so the cron retries. */
export async function markVenueRefundFailed(venueBookingId: string, refundId: string): Promise<boolean> {
  const res = await prisma.venueBooking.updateMany({
    where: { id: venueBookingId, onlineRefundStatus: 'PENDING' },
    data: { onlineRefundStatus: 'FAILED', onlineRefundLastError: `refund ${refundId} failed at Razorpay`.slice(0, 500) },
  })
  return res.count > 0
}
