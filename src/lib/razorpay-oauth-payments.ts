// R2 / GEN-2612-014 part 2 (22 Dec 2026) - ticket payments straight into the
// organiser's connected Razorpay account (OAuth), plus the AforAudience
// buyer fee. Pure logic only (no Prisma) so scripts/razorpay-oauth-payments
// .test.ts can cover it; the DB side lives in razorpay-oauth-payments.server.ts.
//
// Decided (Hitesh, 22 Dec):
//   - Buyer pays a platform fee on top of the tickets: PlatformSettings
//     .audienceBookingFee (paise) per BOOKING (not per seat), GST inclusive;
//     ₹10 when the setting is unset (0). Online (Razorpay) payments only.
//   - Organiser cancels the event -> full refund incl. fee. Buyer cancels ->
//     ticket refunded per the organiser's rules, fee kept.
//   - Razorpay MDR is the organiser's; AforAudience never holds ticket money.
import crypto from 'crypto'
import { computeRefund, type RefundPreview } from '@/lib/refund-policy'

type Env = Record<string, string | undefined>

export const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1'
export const PARTNER_WEBHOOK_PATH = '/api/razorpay/oauth/webhook'
export const PARTNER_WEBHOOK_EVENTS = [
  'payment.captured',
  'payment.failed',
  'refund.processed',
  'refund.failed',
  'account.app.authorization_revoked',
] as const

export type Fetcher = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>

// ---------------------------------------------------------------------------
// Mode availability + fee
// ---------------------------------------------------------------------------

// Client-safe parts (no node:crypto) live in razorpay-online-mode.ts.
export {
  DEFAULT_ONLINE_FEE_PAISE,
  onlineCheckoutTotal,
  onlineFeePaise,
  onlineModeAvailability,
  usesOAuthCheckout,
  type CheckoutTotal,
  type OnlineModeAvailability,
} from '@/lib/razorpay-online-mode'
import type { CheckoutTotal } from '@/lib/razorpay-online-mode'

// ---------------------------------------------------------------------------
// Order body (with or without the platform-fee transfer)
// ---------------------------------------------------------------------------

export type OAuthOrderBody = {
  amount: number
  currency: 'INR'
  receipt: string
  notes: Record<string, string>
  transfers?: { account: string; amount: number; currency: 'INR'; on_hold: boolean }[]
}

export type FeeSplitDecision = { split: true; linkedAccount: string } | { split: false; platformFeeDue: number }

/**
 * RAZORPAY_PLATFORM_FEE_SPLIT ON + a linked account id -> transfer the fee
 * out at capture. Otherwise the fee stays in the order and is recorded as
 * platformFeeDue for later reconciliation / invoicing.
 */
export function feeSplitDecision(splitFlagOn: boolean, feePaise: number, env: Env = process.env): FeeSplitDecision {
  const linked = (env.RAZORPAY_PLATFORM_FEE_LINKED_ACCOUNT || '').trim()
  if (splitFlagOn && linked && feePaise > 0) return { split: true, linkedAccount: linked }
  return { split: false, platformFeeDue: Math.max(0, feePaise) }
}

export function buildOAuthOrderBody(p: {
  totals: CheckoutTotal
  bookingId: string
  eventId: string
  decision: FeeSplitDecision
  receipt?: string
}): OAuthOrderBody {
  const body: OAuthOrderBody = {
    amount: p.totals.totalPaise,
    currency: 'INR',
    receipt: (p.receipt ?? `bkg_${crypto.randomBytes(8).toString('hex')}`).slice(0, 40),
    notes: { bookingId: p.bookingId, eventId: p.eventId.slice(0, 40), feePaise: String(p.totals.feePaise) },
  }
  if (p.decision.split) {
    body.transfers = [{ account: p.decision.linkedAccount, amount: p.totals.feePaise, currency: 'INR', on_hold: false }]
  }
  return body
}

// ---------------------------------------------------------------------------
// Razorpay API calls on the organiser's account (Bearer = OAuth access token)
// ---------------------------------------------------------------------------

// R3 - exported so venue-online-pay.server.ts can refund on the owner's account.
export async function call(fetcher: Fetcher, token: string, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetcher(`${RAZORPAY_API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = parseRazorpayError(res.status, json, method, path)
    // Fields only - never the token or request headers.
    console.error('[razorpay] API error', { method, path, status: err.status, code: err.code, description: err.description, field: err.field, source: err.source, step: err.step, reason: err.reason })
    throw err
  }
  return json
}

/**
 * R2 fix (22 Dec) - a failed Razorpay call with every field Razorpay sends
 * (error.code / description / field / source / step / reason), so logs and
 * refundLastError show why (e.g. a refund larger than the connected
 * account's balance) instead of a bare "invalid request sent".
 */
export class RazorpayApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly description: string | null
  readonly field: string | null
  readonly source: string | null
  readonly step: string | null
  readonly reason: string | null
  constructor(p: { status: number; method: string; path: string; code: string | null; description: string | null; field: string | null; source: string | null; step: string | null; reason: string | null }) {
    const detail = [p.code, p.description, p.field && `field=${p.field}`, p.source && `source=${p.source}`, p.step && `step=${p.step}`, p.reason && `reason=${p.reason}`]
      .filter(Boolean)
      .join('; ')
    super(`Razorpay ${p.method} ${p.path} failed (HTTP ${p.status}): ${detail || 'no error details'}`)
    this.name = 'RazorpayApiError'
    this.status = p.status
    this.code = p.code
    this.description = p.description
    this.field = p.field
    this.source = p.source
    this.step = p.step
    this.reason = p.reason
  }
}

export function parseRazorpayError(status: number, json: any, method: string, path: string): RazorpayApiError {
  const e = json && typeof json === 'object' && json.error && typeof json.error === 'object' ? json.error : {}
  const str = (v: unknown) => (typeof v === 'string' && v && v !== 'NA' ? v.slice(0, 300) : null)
  return new RazorpayApiError({
    status, method, path,
    code: str(e.code), description: str(e.description), field: str(e.field), source: str(e.source), step: str(e.step), reason: str(e.reason),
  })
}

export async function createOAuthOrder(fetcher: Fetcher, token: string, body: OAuthOrderBody): Promise<{ orderId: string; amount: number; currency: string }> {
  const o = await call(fetcher, token, 'POST', '/orders', body)
  if (!o?.id) throw new Error('Razorpay order response had no id')
  return { orderId: String(o.id), amount: Number(o.amount), currency: String(o.currency || 'INR') }
}

export async function fetchOAuthPayment(fetcher: Fetcher, token: string, paymentId: string): Promise<{ id: string; orderId: string | null; status: string; amount: number }> {
  const p = await call(fetcher, token, 'GET', `/payments/${encodeURIComponent(paymentId)}`)
  return { id: String(p.id), orderId: p.order_id ? String(p.order_id) : null, status: String(p.status), amount: Number(p.amount) }
}

export async function refundOAuthPayment(
  fetcher: Fetcher,
  token: string,
  p: { paymentId: string; amountPaise: number; bookingId: string; reason: 'event_cancelled' | 'buyer_cancelled' | 'owner_cancelled' | 'venue_lost' | 'venue_changed' | 'schedule_changed' },
): Promise<{ refundId: string; amount: number; status: string }> {
  const r = await call(fetcher, token, 'POST', `/payments/${encodeURIComponent(p.paymentId)}/refund`, {
    amount: p.amountPaise,
    speed: 'normal',
    receipt: p.bookingId.slice(0, 40),
    notes: { bookingId: p.bookingId, reason: p.reason },
  })
  return { refundId: String(r.id), amount: Number(r.amount), status: String(r.status) }
}

// ---------------------------------------------------------------------------
// Refund amounts
// ---------------------------------------------------------------------------

/** Organiser cancels the event: everything back, fee included. */
export function organiserCancelRefundPaise(paidPaise: number): number {
  return Math.max(0, Math.round(paidPaise))
}

/**
 * Buyer cancels: the ticket part is refunded per the organiser's refund
 * rules (refund-policy.ts tiers), the platform fee is kept.
 */
export function buyerCancelRefundPaise(ticketsPaise: number, eventStart: Date, now: Date): { refundPaise: number; tier: string } {
  const r = computeRefund({ totalAmount: Math.max(0, ticketsPaise) / 100, bookingFeeAmount: 0, paymentMethod: 'ONLINE' }, eventStart, now)
  return { refundPaise: Math.max(0, Math.round(r.refund * 100)), tier: r.tier }
}

/** Cancel-sheet numbers for an OAuth booking: paid incl. fee, refund = ticket part per tiers, fee kept. */
export function oauthBuyerRefundPreview(booking: { totalAmount: number; subtotalAmount: number; bookingFeeAmount: number }, eventStart: Date, now: Date): RefundPreview {
  const { refundPaise, tier } = buyerCancelRefundPaise(Math.round(booking.subtotalAmount * 100), eventStart, now)
  return { tier: tier as RefundPreview['tier'], paid: booking.totalAmount, refund: refundPaise / 100, bookingFee: booking.bookingFeeAmount, feeWithheld: booking.bookingFeeAmount > 0 }
}

// ---------------------------------------------------------------------------
// Signatures
// ---------------------------------------------------------------------------

function hmacEqual(secret: string, data: string, signature: string): boolean {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false
  const expected = crypto.createHmac('sha256', secret).update(data).digest('hex')
  return crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))
}

/**
 * Checkout handler signature for an OAuth (Partner) payment: HMAC-SHA256 of
 * "order_id|payment_id" keyed with the OAuth app's client secret.
 */
export function verifyOAuthPaymentSignature(p: { orderId: string; paymentId: string; signature: string }, env: Env = process.env): boolean {
  if (typeof p.orderId !== 'string' || typeof p.paymentId !== 'string') return false
  return hmacEqual(env.RAZORPAY_OAUTH_CLIENT_SECRET || '', `${p.orderId}|${p.paymentId}`, p.signature)
}

/** Partner webhook: HMAC-SHA256 of the RAW body keyed with RAZORPAY_PARTNER_WEBHOOK_SECRET. */
export function verifyPartnerWebhookSignature(rawBody: string, signature: string | null, env: Env = process.env): boolean {
  return hmacEqual(env.RAZORPAY_PARTNER_WEBHOOK_SECRET || '', rawBody, signature || '')
}

// ---------------------------------------------------------------------------
// Webhook mapping
// ---------------------------------------------------------------------------

export type WebhookAction =
  | { kind: 'captured'; accountId: string | null; bookingId: string | null; orderId: string | null; paymentId: string; amount: number }
  | { kind: 'failed'; accountId: string | null; bookingId: string | null; orderId: string | null; paymentId: string; reason: string }
  | { kind: 'refunded'; accountId: string | null; bookingId: string | null; paymentId: string; refundId: string; amount: number; paymentAmountRefunded: number | null }
  | { kind: 'refund_failed'; accountId: string | null; bookingId: string | null; paymentId: string; refundId: string; amount: number }
  | { kind: 'revoked'; accountId: string }
  | { kind: 'ignore'; reason: string }

/** Maps a Razorpay partner webhook payload to what we do with it. */
export function mapPartnerWebhook(evt: any): WebhookAction {
  const event = typeof evt?.event === 'string' ? evt.event : ''
  const accountId = typeof evt?.account_id === 'string' && evt.account_id ? evt.account_id : null
  const pay = evt?.payload?.payment?.entity
  const notesBooking = (n: any) => (n && typeof n.bookingId === 'string' && n.bookingId ? n.bookingId : null)
  switch (event) {
    case 'payment.captured':
      if (!pay?.id) return { kind: 'ignore', reason: 'no payment entity' }
      return { kind: 'captured', accountId, bookingId: notesBooking(pay.notes), orderId: pay.order_id ?? null, paymentId: String(pay.id), amount: Number(pay.amount) }
    case 'payment.failed':
      if (!pay?.id) return { kind: 'ignore', reason: 'no payment entity' }
      return {
        kind: 'failed', accountId, bookingId: notesBooking(pay.notes), orderId: pay.order_id ?? null, paymentId: String(pay.id),
        reason: String(pay.error_description || pay.error_code || 'payment failed').slice(0, 300),
      }
    case 'refund.processed': {
      const ref = evt?.payload?.refund?.entity
      if (!ref?.id || !ref?.payment_id) return { kind: 'ignore', reason: 'no refund entity' }
      const amountRefunded = pay && String(pay.id) === String(ref.payment_id) && Number.isFinite(Number(pay.amount_refunded)) && pay.amount_refunded !== null ? Number(pay.amount_refunded) : null
      return { kind: 'refunded', accountId, bookingId: notesBooking(ref.notes) ?? notesBooking(pay?.notes), paymentId: String(ref.payment_id), refundId: String(ref.id), amount: Number(ref.amount), paymentAmountRefunded: amountRefunded }
    }
    case 'refund.failed': {
      const ref = evt?.payload?.refund?.entity
      if (!ref?.id || !ref?.payment_id) return { kind: 'ignore', reason: 'no refund entity' }
      return { kind: 'refund_failed', accountId, bookingId: notesBooking(ref.notes) ?? notesBooking(pay?.notes), paymentId: String(ref.payment_id), refundId: String(ref.id), amount: Number(ref.amount) }
    }
    case 'account.app.authorization_revoked':
      if (!accountId) return { kind: 'ignore', reason: 'no account_id' }
      return { kind: 'revoked', accountId }
    default:
      return { kind: 'ignore', reason: `unhandled event ${event || '(none)'}` }
  }
}

/**
 * A payment event belongs to a booking only when the booking's stored
 * Razorpay account matches the webhook's account_id (when both are known)
 * and the order id matches. Stops one organiser's webhook touching another's booking.
 */
export function webhookMatchesPayment(
  action: { accountId: string | null; orderId?: string | null },
  payment: { razorpayAccountId: string | null; razorpayOrderId: string },
): boolean {
  if (action.accountId && payment.razorpayAccountId && action.accountId !== payment.razorpayAccountId) return false
  if (action.orderId && action.orderId !== payment.razorpayOrderId) return false
  return true
}
