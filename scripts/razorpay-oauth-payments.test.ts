// R2 / GEN-2612-014 part 2 (22 Dec 2026) - self-tests for
// src/lib/razorpay-oauth-payments.ts: checkout totals, ₹10 default fee,
// mode availability, fee-split branch (both flags) with an injected
// fetcher, refund amounts (organiser cancel vs buyer cancel), signatures
// and webhook mapping.
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes.
//
//   npx tsx scripts/razorpay-oauth-payments.test.ts
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  DEFAULT_ONLINE_FEE_PAISE,
  PARTNER_WEBHOOK_EVENTS,
  buildOAuthOrderBody,
  buyerCancelRefundPaise,
  createOAuthOrder,
  feeSplitDecision,
  fetchOAuthPayment,
  mapPartnerWebhook,
  onlineCheckoutTotal,
  onlineFeePaise,
  onlineModeAvailability,
  oauthBuyerRefundPreview,
  organiserCancelRefundPaise,
  refundOAuthPayment,
  usesOAuthCheckout,
  verifyOAuthPaymentSignature,
  verifyPartnerWebhookSignature,
  webhookMatchesPayment,
  type Fetcher,
} from '../src/lib/razorpay-oauth-payments'
import { pickerOnlineState } from '../src/lib/razorpay-online-mode'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const DAY = 86_400_000
const hmac = (secret: string, data: string) => crypto.createHmac('sha256', secret).update(data).digest('hex')

function recordingFetcher(reply: any, ok = true, status = 200) {
  const calls: { url: string; init: any }[] = []
  const f: Fetcher = async (url, init) => {
    calls.push({ url, init })
    return { ok, status, json: async () => reply }
  }
  return { f, calls }
}

async function main() {
  await test('totals: ₹200 × 2 + ₹10 fee = ₹410 (fee once per booking)', () => {
    assert.deepEqual(onlineCheckoutTotal(20000, 2, 1000), { ticketsPaise: 40000, feePaise: 1000, totalPaise: 41000 })
    assert.deepEqual(onlineCheckoutTotal(20000, 1, 1000), { ticketsPaise: 20000, feePaise: 1000, totalPaise: 21000 })
    assert.equal(onlineCheckoutTotal(20000, 5, 1000).feePaise, 1000)
  })

  await test('totals: free tickets / zero seats carry no fee; junk inputs clamp to 0', () => {
    assert.deepEqual(onlineCheckoutTotal(0, 3, 1000), { ticketsPaise: 0, feePaise: 0, totalPaise: 0 })
    assert.deepEqual(onlineCheckoutTotal(20000, 0, 1000), { ticketsPaise: 0, feePaise: 0, totalPaise: 0 })
    assert.equal(onlineCheckoutTotal(-5, 2, 1000).totalPaise, 0)
    assert.equal(onlineCheckoutTotal(19999.6, 1, 0).totalPaise, 20000)
  })

  await test('fee: admin setting wins; unset (0/null) falls back to ₹10', () => {
    assert.equal(DEFAULT_ONLINE_FEE_PAISE, 1000)
    assert.equal(onlineFeePaise({ audienceBookingFee: 2500 }), 2500)
    assert.equal(onlineFeePaise({ audienceBookingFee: 0 }), 1000)
    assert.equal(onlineFeePaise(null), 1000)
  })

  await test('mode availability: needs flag ON and CONNECTED', () => {
    assert.deepEqual(onlineModeAvailability(false, 'CONNECTED'), { available: false, reason: 'flag_off' })
    assert.deepEqual(onlineModeAvailability(true, null), { available: false, reason: 'not_connected' })
    assert.deepEqual(onlineModeAvailability(true, 'NEEDS_RECONNECT'), { available: false, reason: 'not_connected' })
    assert.deepEqual(onlineModeAvailability(true, 'REVOKED'), { available: false, reason: 'not_connected' })
    assert.deepEqual(onlineModeAvailability(true, 'CONNECTED'), { available: true })
  })

  await test('event form picker: flag OFF = today; flag ON needs CONNECTED', () => {
    // flag OFF (status route says enabled:false) or unknown -> old behaviour
    assert.equal(pickerOnlineState(false, 'FREE', { enabled: false }), 'disabled')
    assert.equal(pickerOnlineState(false, 'ONLINE', null), 'kept')
    assert.equal(pickerOnlineState(true, 'FREE', { enabled: false }), 'selectable')
    // flag ON
    assert.equal(pickerOnlineState(false, 'FREE', { enabled: true, status: 'CONNECTED' }), 'selectable')
    assert.equal(pickerOnlineState(false, 'FREE', { enabled: true, status: 'NOT_CONNECTED' }), 'needsConnect')
    assert.equal(pickerOnlineState(false, 'ONLINE', { enabled: true, status: 'NEEDS_RECONNECT' }), 'kept')
    assert.equal(pickerOnlineState(true, 'FREE', { enabled: true, status: 'NOT_CONNECTED' }), 'selectable')
  })

  await test('usesOAuthCheckout: only ONLINE + paid + flag + connected', () => {
    const base = { flagOn: true, paymentMode: 'ONLINE', connectionStatus: 'CONNECTED', ticketPaise: 20000 }
    assert.equal(usesOAuthCheckout(base), true)
    assert.equal(usesOAuthCheckout({ ...base, flagOn: false }), false)
    assert.equal(usesOAuthCheckout({ ...base, paymentMode: 'PAY_AT_ENTRY' }), false)
    assert.equal(usesOAuthCheckout({ ...base, paymentMode: 'UPI_DIRECT' }), false)
    assert.equal(usesOAuthCheckout({ ...base, ticketPaise: 0 }), false)
    assert.equal(usesOAuthCheckout({ ...base, connectionStatus: null }), false)
  })

  await test('fee split OFF: fee stays in the order, recorded as platformFeeDue, no transfers', () => {
    const d = feeSplitDecision(false, 1000, { RAZORPAY_PLATFORM_FEE_LINKED_ACCOUNT: 'acc_PLAT' })
    assert.deepEqual(d, { split: false, platformFeeDue: 1000 })
    const body = buildOAuthOrderBody({ totals: onlineCheckoutTotal(20000, 2, 1000), bookingId: 'b1', eventId: 'e1', decision: d, receipt: 'r1' })
    assert.equal(body.amount, 41000)
    assert.equal(body.transfers, undefined)
    assert.deepEqual(body.notes, { bookingId: 'b1', eventId: 'e1', feePaise: '1000' })
  })

  await test('fee split ON: transfers feePaise to the platform linked account', () => {
    const d = feeSplitDecision(true, 1000, { RAZORPAY_PLATFORM_FEE_LINKED_ACCOUNT: 'acc_PLAT' })
    assert.deepEqual(d, { split: true, linkedAccount: 'acc_PLAT' })
    const body = buildOAuthOrderBody({ totals: onlineCheckoutTotal(20000, 2, 1000), bookingId: 'b1', eventId: 'e1', decision: d, receipt: 'r1' })
    assert.equal(body.amount, 41000)
    assert.deepEqual(body.transfers, [{ account: 'acc_PLAT', amount: 1000, currency: 'INR', on_hold: false }])
  })

  await test('fee split ON but no linked account env: falls back to platformFeeDue', () => {
    assert.deepEqual(feeSplitDecision(true, 1000, {}), { split: false, platformFeeDue: 1000 })
  })

  await test('createOAuthOrder: Bearer token on the organiser account, body sent as-is (split ON)', async () => {
    const { f, calls } = recordingFetcher({ id: 'order_X', amount: 41000, currency: 'INR' })
    const body = buildOAuthOrderBody({ totals: onlineCheckoutTotal(20000, 2, 1000), bookingId: 'b1', eventId: 'e1', decision: { split: true, linkedAccount: 'acc_PLAT' }, receipt: 'r1' })
    const o = await createOAuthOrder(f, 'tok_org', body)
    assert.deepEqual(o, { orderId: 'order_X', amount: 41000, currency: 'INR' })
    assert.equal(calls[0].url, 'https://api.razorpay.com/v1/orders')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok_org')
    assert.equal(JSON.parse(calls[0].init.body).transfers[0].amount, 1000)
  })

  await test('createOAuthOrder (split OFF): no transfers key sent', async () => {
    const { f, calls } = recordingFetcher({ id: 'order_Y', amount: 41000, currency: 'INR' })
    const body = buildOAuthOrderBody({ totals: onlineCheckoutTotal(20000, 2, 1000), bookingId: 'b1', eventId: 'e1', decision: { split: false, platformFeeDue: 1000 }, receipt: 'r1' })
    await createOAuthOrder(f, 'tok_org', body)
    assert.equal('transfers' in JSON.parse(calls[0].init.body), false)
  })

  await test('createOAuthOrder: Razorpay error surfaces as a thrown error', async () => {
    const { f } = recordingFetcher({ error: { description: 'Bad token' } }, false, 401)
    await assert.rejects(() => createOAuthOrder(f, 't', buildOAuthOrderBody({ totals: onlineCheckoutTotal(100, 1, 0), bookingId: 'b', eventId: 'e', decision: { split: false, platformFeeDue: 0 } })), /Bad token/)
  })

  await test('fetchOAuthPayment + refundOAuthPayment hit the right endpoints with the token', async () => {
    const p = recordingFetcher({ id: 'pay_1', order_id: 'order_X', status: 'captured', amount: 41000 })
    assert.deepEqual(await fetchOAuthPayment(p.f, 'tok', 'pay_1'), { id: 'pay_1', orderId: 'order_X', status: 'captured', amount: 41000 })
    assert.equal(p.calls[0].url, 'https://api.razorpay.com/v1/payments/pay_1')
    assert.equal(p.calls[0].init.method, 'GET')
    const r = recordingFetcher({ id: 'rfnd_1', amount: 41000, status: 'processed' })
    assert.deepEqual(await refundOAuthPayment(r.f, 'tok', { paymentId: 'pay_1', amountPaise: 41000, bookingId: 'b1', reason: 'event_cancelled' }), { refundId: 'rfnd_1', amount: 41000, status: 'processed' })
    assert.equal(r.calls[0].url, 'https://api.razorpay.com/v1/payments/pay_1/refund')
    assert.equal(JSON.parse(r.calls[0].init.body).amount, 41000)
    assert.equal(r.calls[0].init.headers.Authorization, 'Bearer tok')
  })

  await test('refunds: organiser cancel = full ₹410 incl. fee', () => {
    assert.equal(organiserCancelRefundPaise(41000), 41000)
    assert.equal(organiserCancelRefundPaise(-1), 0)
  })

  // One 7-day rule (24 Dec 2026) - changed expectation: 10 days out was
  // the 50% tier (20000); it is now full. 20 days: '14plus' -> 'full'.
  await test('refunds: buyer cancel = ticket part per the 7-day rule, fee kept', () => {
    const start = new Date('2027-01-30T18:00:00Z')
    assert.deepEqual(buyerCancelRefundPaise(40000, start, new Date(start.getTime() - 20 * DAY)), { refundPaise: 40000, tier: 'full' })
    assert.deepEqual(buyerCancelRefundPaise(40000, start, new Date(start.getTime() - 10 * DAY)), { refundPaise: 40000, tier: 'full' })
    assert.deepEqual(buyerCancelRefundPaise(40000, start, new Date(start.getTime() - 7 * DAY)), { refundPaise: 40000, tier: 'full' })
    assert.deepEqual(buyerCancelRefundPaise(40000, start, new Date(start.getTime() - 6 * DAY)), { refundPaise: 0, tier: 'under7' })
    assert.deepEqual(buyerCancelRefundPaise(40000, start, new Date(start.getTime() - 3 * DAY)), { refundPaise: 0, tier: 'under7' })
    assert.equal(buyerCancelRefundPaise(40000, start, new Date(start.getTime() + DAY)).refundPaise, 0)
  })

  await test('cancel-sheet preview for an OAuth booking matches the buyer refund (fee kept)', () => {
    const start = new Date('2027-01-30T18:00:00Z')
    const bk = { totalAmount: 410, subtotalAmount: 400, bookingFeeAmount: 10 }
    // refund-7: 10 days out was 50pct / 200; now full / 400.
    assert.deepEqual(oauthBuyerRefundPreview(bk, start, new Date(start.getTime() - 10 * DAY)), { tier: 'full', paid: 410, refund: 400, bookingFee: 10, feeWithheld: true })
    assert.deepEqual(oauthBuyerRefundPreview(bk, start, new Date(start.getTime() - 6 * DAY)), { tier: 'under7', paid: 410, refund: 0, bookingFee: 10, feeWithheld: true })
    assert.equal(oauthBuyerRefundPreview(bk, start, new Date(start.getTime() - 20 * DAY)).refund, 400)
  })

  await test('payment signature: HMAC(order|payment) with the OAuth client secret', () => {
    const env = { RAZORPAY_OAUTH_CLIENT_SECRET: 'csecret' }
    const sig = hmac('csecret', 'order_X|pay_1')
    assert.equal(verifyOAuthPaymentSignature({ orderId: 'order_X', paymentId: 'pay_1', signature: sig }, env), true)
    assert.equal(verifyOAuthPaymentSignature({ orderId: 'order_X', paymentId: 'pay_2', signature: sig }, env), false)
    assert.equal(verifyOAuthPaymentSignature({ orderId: 'order_X', paymentId: 'pay_1', signature: sig }, {}), false)
    assert.equal(verifyOAuthPaymentSignature({ orderId: 'order_X', paymentId: 'pay_1', signature: 'zz' }, env), false)
  })

  await test('webhook signature: HMAC(raw body) with the partner webhook secret; fails closed', () => {
    const env = { RAZORPAY_PARTNER_WEBHOOK_SECRET: 'whsec' }
    const raw = '{"event":"payment.captured"}'
    assert.equal(verifyPartnerWebhookSignature(raw, hmac('whsec', raw), env), true)
    assert.equal(verifyPartnerWebhookSignature(raw + ' ', hmac('whsec', raw), env), false)
    assert.equal(verifyPartnerWebhookSignature(raw, null, env), false)
    assert.equal(verifyPartnerWebhookSignature(raw, hmac('whsec', raw), {}), false)
  })

  await test('webhook mapping: captured / failed / refund / revoked / unknown', () => {
    const pay = { id: 'pay_1', order_id: 'order_X', amount: 41000, notes: { bookingId: 'b1' }, error_description: 'Card declined' }
    assert.deepEqual(mapPartnerWebhook({ event: 'payment.captured', account_id: 'acc_ORG', payload: { payment: { entity: pay } } }),
      { kind: 'captured', accountId: 'acc_ORG', bookingId: 'b1', orderId: 'order_X', paymentId: 'pay_1', amount: 41000 })
    assert.deepEqual(mapPartnerWebhook({ event: 'payment.failed', account_id: 'acc_ORG', payload: { payment: { entity: pay } } }),
      { kind: 'failed', accountId: 'acc_ORG', bookingId: 'b1', orderId: 'order_X', paymentId: 'pay_1', reason: 'Card declined' })
    assert.deepEqual(mapPartnerWebhook({ event: 'refund.processed', account_id: 'acc_ORG', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 41000, notes: { bookingId: 'b1' } } } } }),
      { kind: 'refunded', accountId: 'acc_ORG', bookingId: 'b1', paymentId: 'pay_1', refundId: 'rfnd_1', amount: 41000, paymentAmountRefunded: null })
    assert.deepEqual(mapPartnerWebhook({ event: 'account.app.authorization_revoked', account_id: 'acc_ORG' }), { kind: 'revoked', accountId: 'acc_ORG' })
    assert.equal(mapPartnerWebhook({ event: 'account.app.authorization_revoked' }).kind, 'ignore')
    assert.equal(mapPartnerWebhook({ event: 'order.paid' }).kind, 'ignore')
    assert.equal(mapPartnerWebhook({ event: 'payment.captured', payload: {} }).kind, 'ignore')
    assert.deepEqual([...PARTNER_WEBHOOK_EVENTS], ['payment.captured', 'payment.failed', 'refund.processed', 'refund.failed', 'account.app.authorization_revoked'])
  })

  await test('webhook ↔ payment match: account and order must agree', () => {
    const payment = { razorpayAccountId: 'acc_ORG', razorpayOrderId: 'order_X' }
    assert.equal(webhookMatchesPayment({ accountId: 'acc_ORG', orderId: 'order_X' }, payment), true)
    assert.equal(webhookMatchesPayment({ accountId: 'acc_OTHER', orderId: 'order_X' }, payment), false)
    assert.equal(webhookMatchesPayment({ accountId: 'acc_ORG', orderId: 'order_Z' }, payment), false)
    assert.equal(webhookMatchesPayment({ accountId: null, orderId: null }, payment), true)
  })

  console.log(`\n${passed} passed`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
