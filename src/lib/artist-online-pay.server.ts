// R4 / GEN-2612-025 - DB side of artist payments "Pay online" into the
// payee's connected Razorpay account (BUY_IN -> organiser's, PAID ->
// artist's). Pure rules + self-tests: src/lib/artist-online-pay.ts. Reuses
// R1 (tokens, refresh), R2 (Razorpay API calls), R2-fix (owed refunds) and
// the R3 venue shape, with the lineup row (Performance) as the payment row.
import prisma from '@/lib/prisma'
import { isFlagOn } from '@/lib/feature-flags'
import { encryptToken } from '@/lib/token-crypto'
import { getValidAccessToken, oauthMode, type ConnectionStore, type TokenSet } from '@/lib/razorpay-oauth'
import { getOrganiserRazorpayToken, tokenCodec, type ConnectionView } from '@/lib/razorpay-oauth.server'
import { call, createOAuthOrder, fetchOAuthPayment, type Fetcher } from '@/lib/razorpay-oauth-payments'
import { realFetcher } from '@/lib/razorpay-oauth-payments.server'
import { sendPushToUser, notifyAfterResponse } from '@/lib/push'
import { publicName } from '@/lib/public-name'
import {
  artistCaptureOutcome,
  artistPayDirection,
  artistPayOnlineDecision,
  artistRefundDecision,
  artistRefundPush,
  buildArtistOrderBody,
  paidOnlinePayeePush,
  paidOnlinePayerPush,
  type ArtistPayDecision,
  type ArtistRefundTrigger,
  type Party,
  type PayeeConnection,
} from '@/lib/artist-online-pay'
import { carryRefundQualifies, carryRefundTargets } from '@/lib/buyin-carry'
import { carriedPaiseFor, loadCarryRows } from '@/lib/buyin-carry.server'
import { applyRefundProcessed, refundCapJustReached, refundFailureData, refundRetryDecision, type RefundReason } from '@/lib/refund-owed'

// ---------------------------------------------------------------------------
// Artist's connection (same table as R1, keyed by artistId)
// ---------------------------------------------------------------------------

export const prismaArtistConnectionStore: ConnectionStore = {
  find: (artistId, mode) => prisma.organiserRazorpayConnection.findUnique({ where: { artistId_mode: { artistId, mode } } }),
  update: async (id, data) => {
    await prisma.organiserRazorpayConnection.update({ where: { id }, data })
  },
}

/** A valid access token for the artist (refreshed if < 5 min left), or null. */
export function getArtistRazorpayToken(artistId: string): Promise<string | null> {
  return getValidAccessToken(artistId, { store: prismaArtistConnectionStore, codec: tokenCodec })
}

/** Saves (or replaces) the artist's connection for the current mode. */
export async function saveArtistConnection(artistId: string, tokens: TokenSet): Promise<void> {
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
    where: { artistId_mode: { artistId, mode } },
    create: { artistId, mode, ...data },
    update: data,
  })
}

/** What the artist's card shows. A revoked row reads as not connected. */
export async function getArtistConnectionView(artistId: string): Promise<ConnectionView> {
  const mode = oauthMode()
  const row = await prisma.organiserRazorpayConnection.findUnique({ where: { artistId_mode: { artistId, mode } } })
  if (!row || row.status === 'REVOKED') return { status: 'NOT_CONNECTED', accountId: null, mode }
  return { status: row.status === 'NEEDS_RECONNECT' ? 'NEEDS_RECONNECT' : 'CONNECTED', accountId: row.razorpayAccountId || null, mode }
}

const connSelect = { status: true, razorpayAccountId: true, publicToken: true } as const

/** The payee's connection for a row: organiser's for BUY_IN, artist's for PAID. */
export async function getPayeeConnection(payee: Party, ids: { organiserId: string; artistId: string }): Promise<PayeeConnection> {
  const mode = oauthMode()
  const row = payee === 'ORGANISER'
    ? await prisma.organiserRazorpayConnection.findUnique({ where: { organiserId_mode: { organiserId: ids.organiserId, mode } }, select: connSelect })
    : await prisma.organiserRazorpayConnection.findUnique({ where: { artistId_mode: { artistId: ids.artistId, mode } }, select: connSelect })
  return row ?? null
}

/** Connections for many organisers / artists at once (list pages). */
export async function getPayeeConnections(organiserIds: string[], artistIds: string[]): Promise<{ organisers: Map<string, PayeeConnection>; artists: Map<string, PayeeConnection> }> {
  const organisers = new Map<string, PayeeConnection>()
  const artists = new Map<string, PayeeConnection>()
  if (organiserIds.length + artistIds.length === 0) return { organisers, artists }
  const rows = await prisma.organiserRazorpayConnection.findMany({
    where: { mode: oauthMode(), OR: [{ organiserId: { in: [...new Set(organiserIds)] } }, { artistId: { in: [...new Set(artistIds)] } }] },
    select: { organiserId: true, artistId: true, ...connSelect },
  })
  for (const r of rows) {
    const c = { status: r.status, razorpayAccountId: r.razorpayAccountId, publicToken: r.publicToken }
    if (r.organiserId) organisers.set(r.organiserId, c)
    if (r.artistId) artists.set(r.artistId, c)
  }
  return { organisers, artists }
}

function payeeToken(payee: Party, ids: { organiserId: string; artistId: string }): Promise<string | null> {
  return payee === 'ORGANISER' ? getOrganiserRazorpayToken(ids.organiserId) : getArtistRazorpayToken(ids.artistId)
}

// ---------------------------------------------------------------------------
// Pay online
// ---------------------------------------------------------------------------

export type PerformanceForPay = {
  id: string
  eventId: string
  artistId: string
  compensationType: string
  feeAmount: number | null
  buyInAmount: number | null
  directPayStatus: string | null
  expiresAt: Date | null
  cancelledAt: Date | null
  onlinePaidAt: Date | null
  /** B8 - set when this row uses an earlier row's online buy-in. */
  buyInCarriedFromId?: string | null
  event: { organiserId: string; status?: string | null }
}

const ids = (p: PerformanceForPay) => ({ organiserId: p.event.organiserId, artistId: p.artistId })

/** Flag × terms × actor × payee connection × state for one row. */
export async function artistPayOnlineFor(p: PerformanceForPay, actor?: Party): Promise<{ decision: ArtistPayDecision; connection: PayeeConnection }> {
  const flagOn = isFlagOn('RAZORPAY_CONNECT')
  if (!flagOn) return { decision: { ok: false, reason: 'flag_off' }, connection: null }
  const dir = artistPayDirection(p)
  const connection = dir ? await getPayeeConnection(dir.payee, ids(p)) : null
  const carriedPaise = await carriedPaiseFor(prisma, p)
  return { decision: artistPayOnlineDecision({ flagOn, row: { ...p, eventStatus: p.event.status ?? null, carriedPaise }, payeeConnection: connection, actor }), connection }
}

export type ArtistOrderResult = { orderId: string; keyId: string; amount: number; currency: string; kind: 'BUY_IN' | 'PAID' }

/**
 * Creates (or re-uses) the order on the payee's account for the row's
 * stored amount. Re-uses an existing order for the same amount + account so
 * a second tap does not open a second order. Throws on any failure.
 */
export async function createArtistOrder(p: PerformanceForPay, actor: Party, fetcher: Fetcher = realFetcher): Promise<ArtistOrderResult> {
  const { decision, connection } = await artistPayOnlineFor(p, actor)
  if (!decision.ok) throw Object.assign(new Error(`pay online not allowed: ${decision.reason}`), { code: decision.reason })
  const keyId = connection?.publicToken
  if (!connection || !keyId) throw Object.assign(new Error('payee not connected'), { code: 'not_connected' })
  const existing = await prisma.performance.findUnique({ where: { id: p.id }, select: { onlineOrderId: true, onlineAmountPaise: true, onlineAccountId: true } })
  if (existing?.onlineOrderId && existing.onlineAmountPaise === decision.amountPaise && existing.onlineAccountId === connection.razorpayAccountId) {
    return { orderId: existing.onlineOrderId, keyId, amount: decision.amountPaise, currency: 'INR', kind: decision.kind }
  }
  const token = await payeeToken(decision.payee, ids(p))
  if (!token) throw Object.assign(new Error('payee token unavailable'), { code: 'not_connected' })
  const order = await createOAuthOrder(fetcher, token, buildArtistOrderBody({ performanceId: p.id, amountPaise: decision.amountPaise, kind: decision.kind, eventId: p.eventId }))
  await prisma.performance.update({
    where: { id: p.id },
    data: { onlineOrderId: order.orderId, onlineAmountPaise: decision.amountPaise, onlineAccountId: connection.razorpayAccountId },
  })
  return { orderId: order.orderId, keyId, amount: decision.amountPaise, currency: order.currency, kind: decision.kind }
}

/** Server-side check on the payee's account that the payment is captured for this order + amount. */
export async function checkArtistCapture(p: { performanceId: string; paymentId: string; orderId: string; amount: number; fetcher?: Fetcher }): Promise<'captured' | 'authorized' | 'mismatch' | 'other'> {
  const row = await prisma.performance.findUniqueOrThrow({
    where: { id: p.performanceId },
    select: { artistId: true, compensationType: true, feeAmount: true, buyInAmount: true, event: { select: { organiserId: true } } },
  })
  const dir = artistPayDirection(row)
  if (!dir) return 'other'
  const token = await payeeToken(dir.payee, { organiserId: row.event.organiserId, artistId: row.artistId })
  if (!token) throw new Error('Payee Razorpay token unavailable')
  const pay = await fetchOAuthPayment(p.fetcher ?? realFetcher, token, p.paymentId)
  if (pay.orderId !== p.orderId || pay.amount !== p.amount) return 'mismatch'
  if (pay.status === 'captured') return 'captured'
  if (pay.status === 'authorized') return 'authorized'
  return 'other'
}

/**
 * A verified capture (checkout confirm or webhook). Idempotent:
 *  - waiting -> CONFIRMED (same end state as the payee's "Confirm payment
 *    received"), pushes to both sides;
 *  - same payment again -> nothing;
 *  - slot cancelled / expired / confirmed another way -> full refund.
 */
export async function applyArtistCapture(performanceId: string, capture: { paymentId: string; amount: number }): Promise<'confirmed' | 'already' | 'refunded' | 'mismatch' | 'unknown'> {
  const p = await prisma.performance.findUnique({
    where: { id: performanceId },
    include: {
      artist: { select: { userId: true, user: { select: { name: true, displayName: true } } } },
      event: { select: { title: true, status: true, organiser: { select: { userId: true, orgName: true } } } },
    },
  })
  if (!p || !p.onlineOrderId) return 'unknown'
  const outcome = artistCaptureOutcome({ ...p, eventStatus: p.event.status }, capture)
  if (outcome === 'already') return 'already'
  if (outcome === 'mismatch') {
    console.error('[artist-online-pay] capture amount mismatch', { performanceId, amount: capture.amount, expected: p.onlineAmountPaise })
    return 'mismatch'
  }
  const now = new Date()
  if (outcome === 'refund') {
    await prisma.performance.updateMany({ where: { id: p.id, onlinePaymentId: null }, data: { onlinePaymentId: capture.paymentId, onlinePaidAt: now } })
    await refundArtistPayment(p.id, 'captured_after_cancel').catch((e: unknown) => console.error('[artist-online-pay] refund after cancel failed (kept owed)', e))
    return 'refunded'
  }
  const flip = await prisma.performance.updateMany({
    where: { id: p.id, cancelledAt: null, directPayStatus: { in: ['AWAITING_PAYMENT', 'PAID_MARKED'] }, onlinePaymentId: null },
    data: { directPayStatus: 'CONFIRMED', confirmedAt: now, onlinePaymentId: capture.paymentId, onlinePaidAt: now, paidMarkedAt: p.paidMarkedAt ?? now },
  })
  if (flip.count === 0) return 'already'
  const dir = artistPayDirection(p)
  if (dir) {
    const artistName = publicName(p.artist.user, 'The artist')
    const orgName = p.event.organiser.orgName || 'The organiser'
    const payerUser = dir.payer === 'ARTIST' ? p.artist.userId : p.event.organiser.userId
    const payeeUser = dir.payer === 'ARTIST' ? p.event.organiser.userId : p.artist.userId
    const artistUrl = '/dashboard/artist'
    const orgUrl = `/dashboard/organiser/events/${p.eventId}`
    // B8 - a carried row paid only the difference: the pushes name what was paid now.
    const paidAmount = p.buyInCarriedFromId ? capture.amount / 100 : dir.amount
    notifyAfterResponse(async () => {
      await sendPushToUser(payerUser, { ...paidOnlinePayerPush(dir.kind, p.event.title, paidAmount), url: dir.payer === 'ARTIST' ? artistUrl : orgUrl })
      if (payeeUser !== payerUser) {
        await sendPushToUser(payeeUser, { ...paidOnlinePayeePush(dir.kind, dir.payer === 'ARTIST' ? artistName : orgName, p.event.title, paidAmount), url: dir.payer === 'ARTIST' ? orgUrl : artistUrl })
      }
    }, 'artist-online-paid')
  }
  return 'confirmed'
}

// ---------------------------------------------------------------------------
// Refunds (payee's account, idempotent, R2-fix owed/FAILED/retry)
// ---------------------------------------------------------------------------

/**
 * Refund of an online-paid lineup row per the decision table, from the
 * payee's account. Claims the row first (onlineRefundStatus null -> PENDING)
 * so a double tap / replay refunds once. On failure it stays owed (FAILED +
 * attempts + error), the payee gets one push and the cron retries hourly.
 * Returns null when there is nothing to refund. Throws on failure.
 */
export async function refundArtistPayment(
  performanceId: string,
  trigger: ArtistRefundTrigger,
  opts: { fetcher?: Fetcher; now?: Date; eventDate?: Date | null } = {},
): Promise<{ refundId: string; amount: number } | null> {
  const now = opts.now ?? new Date()
  const p = await prisma.performance.findUnique({
    where: { id: performanceId },
    select: {
      id: true, compensationType: true, feeAmount: true, buyInAmount: true, onlinePaymentId: true, onlineAmountPaise: true,
      onlineRefundStatus: true, onlineRefundAttempts: true, cancelledBy: true, event: { select: { date: true } },
      artistId: true, eventId: true, buyInCarriedFromId: true,
    },
  })
  if (!p) return null
  // B8 rule 5 - a row that carries an earlier payment: a qualifying refund
  // gives back every earlier payment too, each to its own Razorpay payment,
  // once (each row is claimed null -> PENDING first). Errors stay owed.
  let chainError: unknown = null
  if (p.buyInCarriedFromId && carryRefundQualifies({ trigger, cancelledBy: p.cancelledBy, eventDate: opts.eventDate ?? p.event.date, now })) {
    chainError = await refundCarriedChain(p, trigger, now, opts.fetcher ?? realFetcher)
  }
  const d = artistRefundDecision({ row: p, trigger, eventDate: opts.eventDate ?? p.event.date, now })
  if (!d.refund) {
    if (chainError) throw chainError
    return null
  }
  const claim = await prisma.performance.updateMany({
    where: { id: p.id, onlineRefundStatus: null },
    data: { onlineRefundStatus: 'PENDING', onlineRefundOwedPaise: d.amountPaise, onlineRefundReason: trigger, onlineRefundLastTriedAt: now },
  })
  if (claim.count === 0) {
    if (chainError) throw chainError
    return null
  }
  let own: { refundId: string; amount: number }
  try {
    own = await attemptArtistRefund(p.id, p.onlinePaymentId as string, d.amountPaise, trigger, opts.fetcher ?? realFetcher)
  } catch (err) {
    await recordArtistRefundFailure(p.id, d.amountPaise, p.onlineRefundAttempts ?? 0, trigger, err, now)
    throw err
  }
  if (chainError) throw chainError
  return own
}

/**
 * B8 - refunds the earlier rows a carried row stands on (carryRefundTargets).
 * Each claim is guarded on onlineRefundStatus null, so a replay, a second
 * trigger or a parallel event-cancel refunds each payment once. Returns the
 * first error (the failed row stays FAILED/owed and the cron retries it).
 */
async function refundCarriedChain(p: { id: string; artistId: string; eventId: string }, trigger: ArtistRefundTrigger, now: Date, fetcher: Fetcher): Promise<unknown> {
  const rows = await loadCarryRows(prisma, p.artistId, p.eventId)
  const targets = carryRefundTargets(rows, p.id)
  let firstError: unknown = null
  for (const id of targets) {
    const t = rows.find((r) => r.id === id)
    if (!t?.onlinePaymentId || !t.onlineAmountPaise) continue
    const claim = await prisma.performance.updateMany({
      where: { id, onlineRefundStatus: null, onlinePaymentId: t.onlinePaymentId },
      data: { onlineRefundStatus: 'PENDING', onlineRefundOwedPaise: t.onlineAmountPaise, onlineRefundReason: trigger, onlineRefundLastTriedAt: now },
    })
    if (claim.count === 0) continue
    try {
      await attemptArtistRefund(id, t.onlinePaymentId, t.onlineAmountPaise, trigger, fetcher)
    } catch (err) {
      const prev = await prisma.performance.findUnique({ where: { id }, select: { onlineRefundAttempts: true } })
      await recordArtistRefundFailure(id, t.onlineAmountPaise, prev?.onlineRefundAttempts ?? 0, trigger, err, now)
      console.error('[buyin-carry] carried refund failed (kept owed)', { performanceId: p.id, carriedFrom: id })
      firstError ??= err
    }
  }
  return firstError
}

async function attemptArtistRefund(performanceId: string, paymentId: string, amountPaise: number, trigger: string, fetcher: Fetcher): Promise<{ refundId: string; amount: number }> {
  const p = await prisma.performance.findUniqueOrThrow({
    where: { id: performanceId },
    select: {
      id: true, eventId: true, artistId: true, compensationType: true, feeAmount: true, buyInAmount: true,
      artist: { select: { userId: true } },
      event: { select: { title: true, organiserId: true, organiser: { select: { userId: true } } } },
    },
  })
  const dir = artistPayDirection(p)
  if (!dir) throw new Error('No payment direction on this performance')
  const token = await payeeToken(dir.payee, { organiserId: p.event.organiserId, artistId: p.artistId })
  if (!token) throw new Error('Payee Razorpay token unavailable')
  const r = await call(fetcher, token, 'POST', `/payments/${encodeURIComponent(paymentId)}/refund`, {
    amount: amountPaise,
    speed: 'normal',
    receipt: `pfr_${p.id}`.slice(0, 40),
    notes: { performanceId: p.id, reason: trigger },
  })
  const refundId = String(r?.id ?? '')
  await prisma.performance.update({ where: { id: p.id }, data: { onlineRefundId: refundId || null, onlineRefundLastError: null } })
  const push = artistRefundPush(p.event.title, amountPaise)
  notifyAfterResponse(async () => {
    await sendPushToUser(p.artist.userId, { ...push, url: '/dashboard/artist' })
    if (p.event.organiser.userId !== p.artist.userId) await sendPushToUser(p.event.organiser.userId, { ...push, url: `/dashboard/organiser/events/${p.eventId}` })
  }, 'artist-online-refund')
  return { refundId, amount: Number(r?.amount ?? amountPaise) }
}

async function recordArtistRefundFailure(performanceId: string, owedPaise: number, prevAttempts: number, trigger: string, error: unknown, now: Date): Promise<void> {
  const f = refundFailureData({ owedPaise, prevAttempts, error, reason: trigger as RefundReason, now })
  await prisma.performance.update({
    where: { id: performanceId },
    data: {
      onlineRefundStatus: f.refundStatus,
      onlineRefundOwedPaise: f.refundOwedPaise,
      onlineRefundAttempts: f.refundAttempts,
      onlineRefundLastError: f.refundLastError,
      onlineRefundLastTriedAt: f.refundLastTriedAt,
      onlineRefundReason: trigger,
    },
  })
  console.error('[refund-owed] artist refund failed, kept as FAILED', { performanceId, attempts: f.refundAttempts, error: f.refundLastError })
  const { alertAdminRefundCap } = await import('@/lib/refund-owed.server')
  if (f.refundAttempts === 1) await notifyPayeeRefundPending(performanceId).catch((e: unknown) => console.error('[refund-owed] payee push failed', e))
  if (refundCapJustReached(f.refundAttempts)) await alertAdminRefundCap({ kind: 'artist', id: performanceId, owedPaise, lastError: f.refundLastError })
}

/** One push to the payee: a refund from their account is waiting (low balance etc). */
async function notifyPayeeRefundPending(performanceId: string): Promise<void> {
  const p = await prisma.performance.findUnique({
    where: { id: performanceId },
    select: {
      eventId: true, compensationType: true, feeAmount: true, buyInAmount: true, onlineRefundOwedPaise: true,
      artist: { select: { userId: true } }, event: { select: { organiser: { select: { userId: true } } } },
    },
  })
  const dir = p && artistPayDirection(p)
  if (!p || !dir) return
  const { refundPendingPushCopy } = await import('@/lib/refund-owed.server')
  const userId = dir.payee === 'ORGANISER' ? p.event.organiser.userId : p.artist.userId
  await sendPushToUser(userId, { ...refundPendingPushCopy(1, p.onlineRefundOwedPaise ?? 0), url: dir.payee === 'ORGANISER' ? `/dashboard/organiser/events/${p.eventId}` : '/dashboard/artist' })
}

/** Cron retry of one FAILED artist refund (claim FAILED -> PENDING first). */
export async function retryArtistRefund(row: {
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
  const claim = await prisma.performance.updateMany({
    where: { id: row.id, onlineRefundStatus: 'FAILED', onlineRefundAttempts: row.onlineRefundAttempts },
    data: { onlineRefundStatus: 'PENDING', onlineRefundLastTriedAt: now },
  })
  if (claim.count === 0) return 'skipped'
  const trigger = row.onlineRefundReason || 'event_cancelled'
  try {
    await attemptArtistRefund(row.id, row.onlinePaymentId, d.amountPaise, trigger, fetcher)
    return 'refunded'
  } catch (err) {
    await recordArtistRefundFailure(row.id, row.onlineRefundOwedPaise ?? d.amountPaise, row.onlineRefundAttempts, trigger, err, now)
    return 'failed'
  }
}

/** Webhook refund.processed: add it up (idempotent per refund id); PROCESSED once refunded >= owed. */
export async function markArtistRefundProcessed(performanceId: string, refund: { refundId: string; amount: number; paymentAmountRefunded?: number | null }): Promise<'processed' | 'partial' | 'unchanged'> {
  const now = new Date()
  const p = await prisma.performance.findUnique({
    where: { id: performanceId },
    select: { onlineRefundStatus: true, onlineRefundOwedPaise: true, onlineRefundedPaise: true, onlineRefundProcessedId: true },
  })
  if (!p) return 'unchanged'
  const r = applyRefundProcessed(
    { refundStatus: p.onlineRefundStatus, refundOwedPaise: p.onlineRefundOwedPaise, refundedPaise: p.onlineRefundedPaise, lastRefundId: p.onlineRefundProcessedId },
    refund,
  )
  if (!r.changed) return 'unchanged'
  await prisma.performance.update({
    where: { id: performanceId },
    data: {
      onlineRefundStatus: r.refundStatus,
      onlineRefundedPaise: r.refundedPaise,
      onlineRefundProcessedId: r.refundId,
      onlineRefundOwedPaise: p.onlineRefundOwedPaise ?? r.owedPaise,
      ...(r.processed ? { onlineRefundId: r.refundId, onlineRefundLastError: null } : {}),
    },
  })
  if (!r.processed) return 'partial'
  await prisma.performance.updateMany({
    where: { id: performanceId, directRefundStatus: { in: ['DUE', 'AS_AGREED'] } },
    data: { directRefundStatus: 'RECEIVED', refundReceivedAt: now },
  })
  return 'processed'
}

/** Webhook refund.failed after Razorpay accepted it: FAILED so the cron retries. */
export async function markArtistRefundFailed(performanceId: string, refundId: string): Promise<boolean> {
  const res = await prisma.performance.updateMany({
    where: { id: performanceId, onlineRefundStatus: 'PENDING' },
    data: { onlineRefundStatus: 'FAILED', onlineRefundLastError: `refund ${refundId} failed at Razorpay`.slice(0, 500) },
  })
  return res.count > 0
}
