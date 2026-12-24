// R2 fix (22 Dec 2026) - self-tests for owed OAuth refunds:
// src/lib/refund-owed.ts (state transitions, retry rules, webhook sums,
// message choice) + RazorpayApiError parsing and refund.failed mapping in
// src/lib/razorpay-oauth-payments.ts.
// Regression shape: on origin/qa refund-owed.ts / RazorpayApiError do not
// exist (a failed refund was reset to null and the ticket read "no amount
// was refunded"), so this fails; on the branch it passes.
//
//   npx tsx scripts/refund-owed.test.ts
import assert from 'node:assert/strict'
import {
  REFUND_MAX_ATTEMPTS,
  REFUND_RETRY_GAP_MS,
  applyRefundFailedWebhook,
  applyRefundProcessed,
  errorText,
  pendingRefundSummary,
  refundCapJustReached,
  refundFailureData,
  refundNote,
  refundRemainingPaise,
  refundRetryDecision,
} from '../src/lib/refund-owed'
import {
  RazorpayApiError,
  call,
  mapPartnerWebhook,
  organiserCancelRefundPaise,
  buyerCancelRefundPaise,
  type Fetcher,
} from '../src/lib/razorpay-oauth-payments'
import { venueRefundDecision, venueWebhookMatches } from '../src/lib/venue-online-pay'

let failed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`not ok - ${name}\n`, err)
  }
}

const now = new Date('2026-12-22T12:00:00Z')
const minsAgo = (m: number) => new Date(now.getTime() - m * 60 * 1000)

async function main() {
  const origError = console.error
  await test('error parsing: Razorpay JSON -> typed error fields', async () => {
    const fetcher: Fetcher = async () => ({
      ok: false, status: 400,
      json: async () => ({ error: { code: 'BAD_REQUEST_ERROR', description: 'invalid request sent', field: 'amount', source: 'business', step: 'refund_initiation', reason: 'insufficient_balance', metadata: {} } }),
    })
    const logged: unknown[] = []
    console.error = (...a: unknown[]) => { logged.push(a) }
    try {
      await assert.rejects(call(fetcher, 'SECRET_TOKEN', 'POST', '/payments/pay_1/refund', { amount: 42000 }), (e: unknown) => {
        assert.ok(e instanceof RazorpayApiError)
        assert.equal(e.status, 400)
        assert.equal(e.code, 'BAD_REQUEST_ERROR')
        assert.equal(e.description, 'invalid request sent')
        assert.equal(e.field, 'amount')
        assert.equal(e.source, 'business')
        assert.equal(e.step, 'refund_initiation')
        assert.equal(e.reason, 'insufficient_balance')
        assert.match(e.message, /HTTP 400/)
        assert.match(e.message, /field=amount/)
        assert.match(e.message, /reason=insufficient_balance/)
        return true
      })
    } finally {
      console.error = origError
    }
    assert.equal(logged.length, 1)
    assert.ok(!JSON.stringify(logged).includes('SECRET_TOKEN'), 'token never logged')
  })

  await test('error parsing: "NA" fields and a non-JSON body become null', async () => {
    console.error = () => {}
    try {
      const naFetcher: Fetcher = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 'BAD_REQUEST_ERROR', description: 'x', field: 'NA', source: 'NA', step: 'NA', reason: 'NA' } }) })
      await assert.rejects(call(naFetcher, 't', 'POST', '/x'), (e: any) => e.field === null && e.reason === null && e.code === 'BAD_REQUEST_ERROR')
      const htmlFetcher: Fetcher = async () => ({ ok: false, status: 502, json: async () => { throw new Error('not json') } })
      await assert.rejects(call(htmlFetcher, 't', 'GET', '/y'), (e: any) => e instanceof RazorpayApiError && e.status === 502 && e.code === null && /no error details/.test(e.message))
    } finally {
      console.error = origError
    }
  })

  await test('errorText strips bearer tokens and caps length', () => {
    assert.equal(errorText(new Error('boom Bearer abc.def')), 'boom Bearer ***')
    assert.equal(errorText('x'.repeat(900)).length, 500)
    assert.equal(errorText(42), 'unknown error')
  })

  await test('fail -> FAILED with owed amount, attempts +1, reason kept', () => {
    const d = refundFailureData({ owedPaise: 42000, prevAttempts: 0, error: new Error('invalid request sent'), reason: 'event_cancelled', now })
    assert.deepEqual(d, { refundStatus: 'FAILED', refundOwedPaise: 42000, refundAttempts: 1, refundLastError: 'invalid request sent', refundLastTriedAt: now, refundReason: 'event_cancelled' })
    assert.equal(refundFailureData({ owedPaise: 100, prevAttempts: 5, error: 'x', reason: 'owner_cancelled', now }).refundAttempts, 6)
  })

  await test('retry: only FAILED rows, 60 min after the last try, same owed amount (never shrunk)', () => {
    const row = { refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: null, refundAttempts: 1, refundLastTriedAt: minsAgo(61) }
    assert.deepEqual(refundRetryDecision(row, now), { retry: true, amountPaise: 42000 })
    assert.deepEqual(refundRetryDecision({ ...row, refundLastTriedAt: minsAgo(59) }, now), { retry: false, reason: 'too_soon' })
    assert.deepEqual(refundRetryDecision({ ...row, refundStatus: 'PENDING' }, now), { retry: false, reason: 'not_failed' })
    assert.deepEqual(refundRetryDecision({ ...row, refundStatus: 'PROCESSED' }, now), { retry: false, reason: 'not_failed' })
    assert.deepEqual(refundRetryDecision({ ...row, refundStatus: null }, now), { retry: false, reason: 'not_failed' })
    assert.deepEqual(refundRetryDecision({ ...row, refundOwedPaise: 0 }, now), { retry: false, reason: 'nothing_owed' })
    assert.deepEqual(refundRetryDecision({ ...row, refundLastTriedAt: null }, now), { retry: true, amountPaise: 42000 })
    assert.equal(REFUND_RETRY_GAP_MS, 60 * 60 * 1000)
  })

  await test('retry: an outside partial refund lowers what is left, not below 0', () => {
    const row = { refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: 40000, refundAttempts: 3, refundLastTriedAt: minsAgo(120) }
    assert.deepEqual(refundRetryDecision(row, now), { retry: true, amountPaise: 2000 })
    assert.deepEqual(refundRetryDecision({ ...row, refundedPaise: 42000 }, now), { retry: false, reason: 'nothing_owed' })
    assert.equal(refundRemainingPaise(100, 500), 0)
    assert.equal(refundRemainingPaise(null, null), 0)
  })

  await test('cap: 72 attempts (~3 days hourly) stops retries; alert fires once', () => {
    assert.equal(REFUND_MAX_ATTEMPTS, 72)
    const row = { refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: null, refundAttempts: 71, refundLastTriedAt: minsAgo(61) }
    assert.equal(refundRetryDecision(row, now).retry, true)
    assert.deepEqual(refundRetryDecision({ ...row, refundAttempts: 72 }, now), { retry: false, reason: 'cap_reached' })
    assert.equal(refundCapJustReached(71), false)
    assert.equal(refundCapJustReached(72), true)
    assert.equal(refundCapJustReached(73), false)
  })

  await test('webhook: AFA refund processed (retry success) -> PROCESSED', () => {
    const r = applyRefundProcessed({ refundStatus: 'PENDING', refundOwedPaise: 42000, refundedPaise: null, lastRefundId: null }, { refundId: 'rfnd_1', amount: 42000 })
    assert.deepEqual(r, { changed: true, refundStatus: 'PROCESSED', refundedPaise: 42000, refundId: 'rfnd_1', processed: true, owedPaise: 42000 })
  })

  await test('webhook: replay of the same refund id changes nothing', () => {
    const r = applyRefundProcessed({ refundStatus: 'PROCESSED', refundOwedPaise: 42000, refundedPaise: 42000, lastRefundId: 'rfnd_1' }, { refundId: 'rfnd_1', amount: 42000 })
    assert.deepEqual(r, { changed: false })
    const r2 = applyRefundProcessed({ refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: 40000, lastRefundId: 'rfnd_1' }, { refundId: 'rfnd_1', amount: 40000 })
    assert.deepEqual(r2, { changed: false })
  })

  await test('webhook: external dashboard refund with nothing owed in AFA -> PROCESSED for that amount', () => {
    const r = applyRefundProcessed({ refundStatus: null, refundOwedPaise: null, refundedPaise: null, lastRefundId: null }, { refundId: 'rfnd_dash', amount: 40000 })
    assert.deepEqual(r, { changed: true, refundStatus: 'PROCESSED', refundedPaise: 40000, refundId: 'rfnd_dash', processed: true, owedPaise: 40000 })
  })

  await test('webhook: partial sums - stays FAILED until refunded >= owed', () => {
    const s1 = { refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: null, lastRefundId: null }
    const r1 = applyRefundProcessed(s1, { refundId: 'rfnd_a', amount: 40000 })
    assert.ok(r1.changed)
    if (!r1.changed) return
    assert.equal(r1.refundStatus, 'FAILED')
    assert.equal(r1.processed, false)
    assert.equal(r1.refundedPaise, 40000)
    const r2 = applyRefundProcessed({ refundStatus: r1.refundStatus, refundOwedPaise: 42000, refundedPaise: r1.refundedPaise, lastRefundId: r1.refundId }, { refundId: 'rfnd_b', amount: 2000 })
    assert.ok(r2.changed && r2.processed && r2.refundStatus === 'PROCESSED' && r2.refundedPaise === 42000)
  })

  await test('webhook: payment.amount_refunded (total) wins and is replay-safe', () => {
    const s = { refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: 40000, lastRefundId: 'rfnd_a' }
    const r = applyRefundProcessed(s, { refundId: 'rfnd_a', amount: 40000, paymentAmountRefunded: 40000 })
    assert.deepEqual(r, { changed: false })
    const r2 = applyRefundProcessed(s, { refundId: 'rfnd_b', amount: 2000, paymentAmountRefunded: 42000 })
    assert.ok(r2.changed && r2.processed && r2.refundedPaise === 42000)
  })

  await test('webhook refund.failed: PENDING -> FAILED, PROCESSED untouched', () => {
    assert.equal(applyRefundFailedWebhook({ refundStatus: 'PENDING' }).changed, true)
    assert.equal(applyRefundFailedWebhook({ refundStatus: 'PROCESSED' }).changed, false)
    assert.equal(applyRefundFailedWebhook({ refundStatus: 'FAILED' }).changed, false)
  })

  await test('webhook mapping: refund.processed carries amount_refunded; refund.failed maps', () => {
    const evt = { event: 'refund.processed', account_id: 'acc_1', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 40000, notes: {} } }, payment: { entity: { id: 'pay_1', amount: 42000, amount_refunded: 40000, notes: { bookingId: 'b1' } } } } }
    assert.deepEqual(mapPartnerWebhook(evt), { kind: 'refunded', accountId: 'acc_1', bookingId: 'b1', paymentId: 'pay_1', refundId: 'rfnd_1', amount: 40000, paymentAmountRefunded: 40000 })
    const f = mapPartnerWebhook({ ...evt, event: 'refund.failed' })
    assert.deepEqual(f, { kind: 'refund_failed', accountId: 'acc_1', bookingId: 'b1', paymentId: 'pay_1', refundId: 'rfnd_1', amount: 40000 })
    assert.equal(mapPartnerWebhook({ event: 'refund.failed', payload: {} }).kind, 'ignore')
    const vb = { onlineAccountId: 'acc_1', onlineOrderId: 'order_1', onlinePaymentId: 'pay_1' }
    assert.equal(venueWebhookMatches({ kind: 'refund_failed', accountId: 'acc_1', paymentId: 'pay_X' }, vb), false)
    assert.equal(venueWebhookMatches({ kind: 'refund_failed', accountId: 'acc_1', paymentId: 'pay_1' }, vb), true)
  })

  await test('owed amounts: organiser cancel full incl. fee; buyer cancel policy part; venue full', () => {
    assert.equal(organiserCancelRefundPaise(42000), 42000)
    const start = new Date('2026-12-30T18:00:00+05:30')
    const far = buyerCancelRefundPaise(41000, start, new Date('2026-12-20T10:00:00+05:30'))
    assert.ok(far.refundPaise <= 41000 && far.refundPaise >= 0)
    const late = buyerCancelRefundPaise(41000, start, new Date('2026-12-30T17:00:00+05:30'))
    assert.ok(late.refundPaise <= far.refundPaise)
    assert.deepEqual(venueRefundDecision({ onlinePaymentId: 'pay_1', onlineAmountPaise: 500000, onlineRefundStatus: null }, 'owner_cancelled', { showDate: start }), { refund: true, amountPaise: 500000 })
    assert.deepEqual(venueRefundDecision({ onlinePaymentId: 'pay_1', onlineAmountPaise: 500000, onlineRefundStatus: 'FAILED' }, 'event_cancelled', { showDate: start }), { refund: false, reason: 'already_refunding' })
  })

  await test('message choice: refunded / pending / nothing owed', () => {
    const base = { bookingStatus: 'CANCELLED', refundAmountRupees: 0, refundStatus: null, refundOwedPaise: null, refundedPaise: null }
    assert.deepEqual(refundNote(base), { kind: 'none' }) // free / pay at entry / policy ₹0
    assert.deepEqual(refundNote({ ...base, refundStatus: 'FAILED', refundOwedPaise: 42000 }), { kind: 'pending', amountRupees: 420 })
    assert.deepEqual(refundNote({ ...base, refundStatus: 'FAILED', refundOwedPaise: 42000, refundedPaise: 40000 }), { kind: 'pending', amountRupees: 20 })
    assert.deepEqual(refundNote({ ...base, refundStatus: 'PENDING', refundOwedPaise: 42000 }), { kind: 'in_progress', amountRupees: 420 })
    // B4 D (23 Dec): 'refunded' only once PROCESSED; until then 'in progress'.
    assert.deepEqual(refundNote({ ...base, bookingStatus: 'REFUNDED', refundAmountRupees: 420, refundStatus: 'PENDING', refundOwedPaise: 42000 }), { kind: 'in_progress', amountRupees: 420 })
    assert.deepEqual(refundNote({ ...base, bookingStatus: 'REFUNDED', refundAmountRupees: 400, refundStatus: 'PROCESSED', refundedPaise: 40000 }), { kind: 'refunded', amountRupees: 400 })
    assert.deepEqual(refundNote({ ...base, refundStatus: 'PROCESSED', refundedPaise: 40000 }), { kind: 'refunded', amountRupees: 400 })
    assert.deepEqual(refundNote({ ...base, bookingStatus: 'REFUNDED', refundAmountRupees: 150 }), { kind: 'refunded', amountRupees: 150 }) // old platform refunds unchanged
  })

  await test('B4 D: in progress / waiting for balance / refunded / free ticket', () => {
    const base = { bookingStatus: 'CANCELLED', refundAmountRupees: 0, refundStatus: null, refundOwedPaise: null, refundedPaise: null }
    assert.deepEqual(refundNote({ ...base, refundStatus: 'PENDING', refundOwedPaise: 50000 }), { kind: 'in_progress', amountRupees: 500 })
    assert.deepEqual(refundNote({ ...base, refundStatus: 'FAILED', refundOwedPaise: 50000 }), { kind: 'pending', amountRupees: 500 })
    assert.deepEqual(refundNote({ ...base, bookingStatus: 'REFUNDED', refundAmountRupees: 500, refundStatus: 'PROCESSED', refundedPaise: 50000 }), { kind: 'refunded', amountRupees: 500 })
    assert.deepEqual(refundNote({ ...base, totalAmount: 0 }), { kind: 'free' })
    assert.deepEqual(refundNote({ ...base, totalAmount: 300 }), { kind: 'none' })
  })

  await test('banner summary: count and paise of what is still owed', () => {
    assert.deepEqual(pendingRefundSummary([]), { count: 0, paise: 0 })
    assert.deepEqual(pendingRefundSummary([{ refundOwedPaise: 42000, refundedPaise: null }, { refundOwedPaise: 10000, refundedPaise: 10000 }, { refundOwedPaise: 5000, refundedPaise: 1000 }]), { count: 2, paise: 46000 })
  })

  if (failed > 0) {
    console.error(`\n${failed} test(s) failed`)
    process.exit(1)
  }
  console.log('\nall refund-owed self-tests passed')
}

main()
