// R4 / GEN-2612-025 (22 Dec 2026) - self-tests for src/lib/artist-online-pay.ts:
// who can pay online (flag × which side is connected × terms × row state),
// amount = stored agreed amount, order body (no fee), webhook mapping for
// artist payments, capture outcome and the refund decision table.
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes.
//
//   npx tsx scripts/artist-online-pay.test.ts
import assert from 'node:assert/strict'
import {
  ARTIST_PAYMENT_PLATFORM_FEE_PAISE,
  ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS,
  MIN_ORDER_PAISE,
  artistAmountPaise,
  artistCaptureOutcome,
  artistPayDirection,
  artistPayOnlineDecision,
  artistRefundDecision,
  artistCancelOutcome,
  artistWebhookMatches,
  artistWithdrawRefundTerms,
  artistWithdrewOrganiserPush,
  buildArtistOrderBody,
  callerSide,
  isArtistPaidOnline,
  paidOnlinePayeePush,
  paidOnlinePayerPush,
  payeeSide,
  performanceIdFromWebhook,
} from '../src/lib/artist-online-pay'
import { venueBookingIdFromWebhook } from '../src/lib/venue-online-pay'
import { mapPartnerWebhook } from '../src/lib/razorpay-oauth-payments'
import { connectReturnPath, parseConnectRole } from '../src/lib/razorpay-oauth'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const NOW = Date.parse('2026-12-22T12:00:00Z')
const conn = { status: 'CONNECTED', razorpayAccountId: 'acc_TxVEuRQ7UcKdtM', publicToken: 'rzp_test_oauth_pub' }
const buyIn = { compensationType: 'BUY_IN', buyInAmount: 500, feeAmount: null, directPayStatus: 'AWAITING_PAYMENT', expiresAt: new Date(NOW + 3600_000), cancelledAt: null }
const paid = { compensationType: 'PAID', feeAmount: 2500, buyInAmount: null, directPayStatus: 'AWAITING_PAYMENT', expiresAt: new Date(NOW + 3600_000), cancelledAt: null }

// --- direction / amount source ----------------------------------------------
test('direction from stored terms: BUY_IN artist->organiser, PAID organiser->artist, FREE none', () => {
  assert.deepEqual(artistPayDirection(buyIn), { kind: 'BUY_IN', payer: 'ARTIST', payee: 'ORGANISER', amount: 500 })
  assert.deepEqual(artistPayDirection(paid), { kind: 'PAID', payer: 'ORGANISER', payee: 'ARTIST', amount: 2500 })
  assert.equal(artistPayDirection({ compensationType: 'FREE', feeAmount: 100 }), null)
  assert.equal(artistPayDirection({ compensationType: 'PAID', feeAmount: 0 }), null)
  assert.equal(artistPayDirection({ compensationType: 'BUY_IN', buyInAmount: null }), null)
  assert.equal(artistPayDirection({ compensationType: 'PAID', feeAmount: Number.NaN }), null)
  assert.equal(payeeSide(buyIn), 'ORGANISER')
  assert.equal(payeeSide(paid), 'ARTIST')
})
test('amount = the stored agreed amount in paise (never the event default; the wrong-kind field is ignored)', () => {
  assert.equal(artistAmountPaise(buyIn), 50000)
  assert.equal(artistAmountPaise(paid), 250000)
  assert.equal(artistAmountPaise({ compensationType: 'PAID', feeAmount: 1234.56, buyInAmount: 99 }), 123456)
  assert.equal(artistAmountPaise({ compensationType: 'BUY_IN', feeAmount: 9999, buyInAmount: 1.5 }), 150)
  assert.equal(artistAmountPaise({ compensationType: 'FREE' }), 0)
  assert.equal(ARTIST_PAYMENT_PLATFORM_FEE_PAISE, 0)
})

// --- who can pay online -----------------------------------------------------
test('flag OFF -> never (whatever is connected)', () => {
  for (const row of [buyIn, paid]) {
    assert.deepEqual(artistPayOnlineDecision({ flagOn: false, row, payeeConnection: conn, now: NOW }), { ok: false, reason: 'flag_off' })
  }
})
test('B8: a carried credit -> the artist pays only the difference online', () => {
  const d = artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, carriedPaise: 30000 }, payeeConnection: conn, actor: 'ARTIST', now: NOW })
  assert.equal(d.ok && d.amountPaise, 20000)
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, carriedPaise: 50000 }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'bad_amount' })
  const none = artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, carriedPaise: null }, payeeConnection: conn, now: NOW })
  assert.equal(none.ok && none.amountPaise, 50000)
})
test('FREE / no amount -> no_terms', () => {
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, compensationType: 'FREE' }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'no_terms' })
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...paid, feeAmount: 0 }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'no_terms' })
})
test('only the payer may pay: BUY_IN -> artist, PAID -> organiser', () => {
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: buyIn, payeeConnection: conn, actor: 'ORGANISER', now: NOW }), { ok: false, reason: 'not_payer' })
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: paid, payeeConnection: conn, actor: 'ARTIST', now: NOW }), { ok: false, reason: 'not_payer' })
  assert.equal(artistPayOnlineDecision({ flagOn: true, row: buyIn, payeeConnection: conn, actor: 'ARTIST', now: NOW }).ok, true)
  assert.equal(artistPayOnlineDecision({ flagOn: true, row: paid, payeeConnection: conn, actor: 'ORGANISER', now: NOW }).ok, true)
})
test('payee side not connected / revoked / needs reconnect / no public token -> not_connected', () => {
  for (const c of [null, { ...conn, status: 'REVOKED' }, { ...conn, status: 'NEEDS_RECONNECT' }, { ...conn, publicToken: null }, { ...conn, razorpayAccountId: '' }]) {
    for (const row of [buyIn, paid]) {
      assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row, payeeConnection: c, now: NOW }), { ok: false, reason: 'not_connected' })
    }
  }
})
test('flag ON + payee connected + approved & awaiting -> ok with kind, sides and stored amount', () => {
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: buyIn, payeeConnection: conn, now: NOW }), { ok: true, amountPaise: 50000, kind: 'BUY_IN', payer: 'ARTIST', payee: 'ORGANISER' })
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: paid, payeeConnection: conn, now: NOW }), { ok: true, amountPaise: 250000, kind: 'PAID', payer: 'ORGANISER', payee: 'ARTIST' })
})
test('row state: cancelled / already paid online / not awaiting / expired', () => {
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, cancelledAt: new Date(NOW) }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'cancelled' })
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, onlinePaidAt: new Date(NOW) }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'already_paid' })
  for (const d of [null, undefined, 'PAID_MARKED', 'CONFIRMED', 'CANCELLED', 'EXPIRED']) {
    assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...paid, directPayStatus: d }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'not_awaiting' })
  }
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...paid, expiresAt: new Date(NOW - 1) }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'expired' })
  assert.equal(artistPayOnlineDecision({ flagOn: true, row: { ...paid, expiresAt: new Date(NOW) }, payeeConnection: conn, now: NOW }).ok, true)
  assert.equal(artistPayOnlineDecision({ flagOn: true, row: { ...paid, expiresAt: null }, payeeConnection: conn, now: NOW }).ok, true)
})
test('below Razorpay minimum (₹1) -> bad_amount', () => {
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...buyIn, buyInAmount: 0.5 }, payeeConnection: conn, now: NOW }), { ok: false, reason: 'bad_amount' })
  assert.equal(MIN_ORDER_PAISE, 100)
})

test('callerSide: the payer side when the caller is on it; one user on both sides pays as the payer', () => {
  assert.equal(callerSide('ARTIST', true, false), 'ARTIST')
  assert.equal(callerSide('ARTIST', false, true), 'ORGANISER')
  assert.equal(callerSide('ORGANISER', true, true), 'ORGANISER')
  assert.equal(callerSide('ARTIST', true, true), 'ARTIST')
  assert.equal(callerSide('ORGANISER', false, false), null)
})

// --- order body -------------------------------------------------------------
test('order body: stored amount, INR, notes.performanceId + kind, no transfers (no fee)', () => {
  const b = buildArtistOrderBody({ performanceId: 'perf_1', amountPaise: 50000, kind: 'BUY_IN', eventId: 'evt_1' })
  assert.deepEqual(b, { amount: 50000, currency: 'INR', receipt: 'pf_perf_1', notes: { kind: 'artist_buy_in', performanceId: 'perf_1', eventId: 'evt_1' } })
  assert.equal('transfers' in b, false)
  assert.equal(buildArtistOrderBody({ performanceId: 'p', amountPaise: 100, kind: 'PAID' }).notes.kind, 'artist_fee')
  assert.ok(buildArtistOrderBody({ performanceId: 'x'.repeat(60), amountPaise: 100, kind: 'PAID' }).receipt.length <= 40)
})

// --- webhook mapping --------------------------------------------------------
const captured = {
  event: 'payment.captured',
  account_id: 'acc_TxVEuRQ7UcKdtM',
  payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 50000, notes: { kind: 'artist_buy_in', performanceId: 'perf_1' } } } },
}
test('webhook: performanceId from payment notes / refund notes; venue + ticket events are not artist payments', () => {
  assert.equal(performanceIdFromWebhook(captured), 'perf_1')
  assert.equal(performanceIdFromWebhook({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', notes: { performanceId: 'perf_2' } } } } }), 'perf_2')
  assert.equal(performanceIdFromWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: 'p', notes: { venueBookingId: 'vb_1' } } } } }), null)
  assert.equal(performanceIdFromWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: 'p', notes: { bookingId: 'b_1' } } } } }), null)
  assert.equal(performanceIdFromWebhook({}), null)
  // an artist payment is not mistaken for a venue booking either
  assert.equal(venueBookingIdFromWebhook(captured), null)
})
test('webhook: account + order must match the stored payee account / order; refunds must match the payment', () => {
  const a = mapPartnerWebhook(captured) as any
  const row = { onlineAccountId: 'acc_TxVEuRQ7UcKdtM', onlineOrderId: 'order_1', onlinePaymentId: null }
  assert.equal(artistWebhookMatches(a, row), true)
  assert.equal(artistWebhookMatches({ ...a, accountId: 'acc_other' }, row), false)
  assert.equal(artistWebhookMatches({ ...a, orderId: 'order_2' }, row), false)
  assert.equal(artistWebhookMatches(a, { ...row, onlineOrderId: null }), false)
  assert.equal(artistWebhookMatches({ kind: 'refunded', accountId: 'acc_TxVEuRQ7UcKdtM', paymentId: 'pay_x' }, { ...row, onlinePaymentId: 'pay_1' }), false)
  assert.equal(artistWebhookMatches({ kind: 'refunded', accountId: 'acc_TxVEuRQ7UcKdtM', paymentId: 'pay_1' }, { ...row, onlinePaymentId: 'pay_1' }), true)
})

// --- capture outcome --------------------------------------------------------
test('capture: waiting -> confirm; replay -> already; cancelled/expired/confirmed -> refund; wrong amount -> mismatch', () => {
  const cap = { paymentId: 'pay_1', amount: 50000 }
  assert.equal(artistCaptureOutcome({ directPayStatus: 'AWAITING_PAYMENT', onlineAmountPaise: 50000 }, cap), 'confirm')
  assert.equal(artistCaptureOutcome({ directPayStatus: 'PAID_MARKED', onlineAmountPaise: 50000 }, cap), 'confirm')
  assert.equal(artistCaptureOutcome({ directPayStatus: 'CONFIRMED', onlinePaymentId: 'pay_1', onlineAmountPaise: 50000 }, cap), 'already')
  for (const d of ['CONFIRMED', 'CANCELLED', 'EXPIRED']) assert.equal(artistCaptureOutcome({ directPayStatus: d, onlineAmountPaise: 50000 }, cap), 'refund')
  assert.equal(artistCaptureOutcome({ directPayStatus: 'AWAITING_PAYMENT', cancelledAt: new Date(NOW), onlineAmountPaise: 50000 }, cap), 'refund')
  assert.equal(artistCaptureOutcome({ directPayStatus: 'AWAITING_PAYMENT', onlineAmountPaise: 40000 }, cap), 'mismatch')
})

// --- refund decision table --------------------------------------------------
const paidBuyIn = { ...buyIn, onlinePaymentId: 'pay_1', onlineAmountPaise: 50000, onlineRefundStatus: null }
const paidFee = { ...paid, onlinePaymentId: 'pay_2', onlineAmountPaise: 250000, onlineRefundStatus: null }
const day = 24 * 3600_000
test('refund: not paid online -> nothing; already refunding (PENDING/FAILED/PROCESSED) -> nothing', () => {
  assert.deepEqual(artistRefundDecision({ row: { ...paidBuyIn, onlinePaymentId: null }, trigger: 'event_cancelled' }), { refund: false, reason: 'not_paid_online' })
  for (const s of ['PENDING', 'FAILED', 'PROCESSED']) {
    assert.deepEqual(artistRefundDecision({ row: { ...paidBuyIn, onlineRefundStatus: s }, trigger: 'event_cancelled' }), { refund: false, reason: 'already_refunding' })
  }
})
test('refund BUY_IN: event cancelled / organiser cancels slot / captured after cancel -> full', () => {
  for (const t of ['event_cancelled', 'organiser_cancelled', 'captured_after_cancel'] as const) {
    assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: t, eventDate: new Date(NOW + 2 * day), now: NOW }), { refund: true, amountPaise: 50000 })
  }
})
test(`refund BUY_IN: artist withdraws >= ${ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS} days before -> full; inside -> none`, () => {
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: new Date(NOW + 30 * day), now: NOW }), { refund: true, amountPaise: 50000 })
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: new Date(NOW + 2 * day), now: NOW }), { refund: false, reason: 'inside_window' })
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: null, now: NOW }), { refund: false, reason: 'inside_window' })
})
// One 7-day rule (24 Dec 2026) - changed expectation: the PAID reason was
// 'agree_with_artist' for every cancel. Still no automatic refund (the
// artist repays by hand), but the reason now says DUE or no refund.
test('refund PAID (organiser paid artist): never automatic; DUE / no refund by the rule', () => {
  for (const t of ['event_cancelled', 'organiser_cancelled', 'artist_withdrew'] as const) {
    assert.deepEqual(artistRefundDecision({ row: paidFee, trigger: t, eventDate: new Date(NOW + 30 * day), now: NOW }), { refund: false, reason: 'fee_repay_due' })
  }
  // Organiser cancels under 7 days: the fee stays with the artist.
  for (const t of ['event_cancelled', 'organiser_cancelled'] as const) {
    assert.deepEqual(artistRefundDecision({ row: paidFee, trigger: t, eventDate: new Date(NOW + 3 * day), now: NOW }), { refund: false, reason: 'fee_no_refund' })
  }
  // Artist withdraws under 7 days: still due in full (the receiver cancelled).
  assert.deepEqual(artistRefundDecision({ row: paidFee, trigger: 'artist_withdrew', eventDate: new Date(NOW + 3 * day), now: NOW }), { refund: false, reason: 'fee_repay_due' })
  assert.deepEqual(artistRefundDecision({ row: paidFee, trigger: 'captured_after_cancel' }), { refund: true, amountPaise: 250000 })
})

test('artistCancelOutcome at 8 / 7 / 6 India days, both kinds and both sides', () => {
  const show = new Date('2027-01-20T00:00:00Z')
  const at = (d: string) => new Date(`${d}T12:00:00+05:30`)
  const days = { 8: at('2027-01-12'), 7: at('2027-01-13'), 6: at('2027-01-14') } as const
  for (const [n, now] of Object.entries(days)) {
    const rule = Number(n) >= 7 ? 'FULL' : 'NONE'
    assert.equal(artistCancelOutcome({ kind: 'BUY_IN', cancelledBy: 'ARTIST', eventDate: show, now }), rule, `buy-in artist ${n}`)
    assert.equal(artistCancelOutcome({ kind: 'BUY_IN', cancelledBy: 'ORGANISER', eventDate: show, now }), 'FULL', `buy-in organiser ${n}`)
    assert.equal(artistCancelOutcome({ kind: 'PAID', cancelledBy: 'ORGANISER', eventDate: show, now }), rule, `fee organiser ${n}`)
    assert.equal(artistCancelOutcome({ kind: 'PAID', cancelledBy: 'ARTIST', eventDate: show, now }), 'FULL', `fee artist ${n}`)
  }
})

// --- misc -------------------------------------------------------------------
test('paid online needs both the capture time and the payment id', () => {
  assert.equal(isArtistPaidOnline({ onlinePaidAt: new Date(NOW), onlinePaymentId: 'pay_1' }), true)
  assert.equal(isArtistPaidOnline({ onlinePaidAt: new Date(NOW), onlinePaymentId: null }), false)
  assert.equal(isArtistPaidOnline({}), false)
})
test('push copy names the amount and event, per direction', () => {
  assert.match(paidOnlinePayerPush('BUY_IN', 'Open Mic', 500).body, /buy-in.*Open Mic/)
  assert.match(paidOnlinePayeePush('PAID', 'Mausami', 'Open Mic', 2500).body, /Mausami paid you/)
})

// --- connect role (R1 routes reused for artists) -----------------------------
test('parseConnectRole: "artist" is artist; venue/organiser unchanged', () => {
  assert.equal(parseConnectRole('artist'), 'artist')
  assert.equal(parseConnectRole('venue'), 'venue')
  for (const v of [null, '', 'ARTIST', 'organiser']) assert.equal(parseConnectRole(v), 'organiser')
})
test('connectReturnPath: artist -> artist settings page', () => {
  assert.equal(connectReturnPath('artist', 'connected'), '/dashboard/artist/edit?razorpay=connected')
  assert.equal(connectReturnPath('artist', 'failed'), '/dashboard/artist/edit?razorpay=failed')
})

// --- 23 Dec B2 (artist cancel) ----------------------------------------------
test('B2-B: online buy-in withdraw rule is 7 days (not the 15-day cash term)', () => {
  assert.equal(ARTIST_WITHDRAW_FULL_REFUND_MIN_DAYS, 7)
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: new Date(NOW + 8 * day), now: NOW }), { refund: true, amountPaise: 50000 })
  assert.deepEqual(artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: new Date(NOW + 5 * day), now: NOW }), { refund: false, reason: 'inside_window' })
})
test('B2-A6: artist who withdrew earlier is NOT refunded when the event is later cancelled', () => {
  assert.deepEqual(artistRefundDecision({ row: { ...paidBuyIn, cancelledBy: 'ARTIST' }, trigger: 'event_cancelled', eventDate: new Date(NOW + 3 * day), now: NOW }), { refund: false, reason: 'artist_withdrew_earlier' })
  assert.deepEqual(artistRefundDecision({ row: { ...paidBuyIn, cancelledBy: 'ORGANISER' }, trigger: 'event_cancelled', now: NOW }), { refund: true, amountPaise: 50000 })
})
test('B2-A2: no online payment for a cancelled event; capture after event cancel is refunded', () => {
  const row = { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'AWAITING_PAYMENT', expiresAt: null, cancelledAt: null, onlinePaidAt: null }
  assert.equal(artistPayOnlineDecision({ flagOn: true, row, payeeConnection: conn, actor: 'ARTIST', now: NOW }).ok, true)
  assert.deepEqual(artistPayOnlineDecision({ flagOn: true, row: { ...row, eventStatus: 'CANCELLED' }, payeeConnection: conn, actor: 'ARTIST', now: NOW }), { ok: false, reason: 'cancelled' })
  assert.equal(artistCaptureOutcome({ directPayStatus: 'AWAITING_PAYMENT', onlineAmountPaise: 50000, eventStatus: 'CANCELLED' }, { paymentId: 'pay_x', amount: 50000 }), 'refund')
})
test('B2-B: withdraw terms shown = rule applied (deadline = 7 IST days before the show)', () => {
  // Show on 30 Dec (IST); now 22 Dec 17:30 IST -> 8 days -> full, deadline 23 Dec.
  const show = new Date('2026-12-30T13:30:00Z')
  const t = artistWithdrawRefundTerms(show, NOW)
  assert.equal(t.full, true)
  if (t.full) assert.equal(t.deadline.toISOString().slice(0, 10), '2026-12-23')
  // Withdrawing ON the deadline day still refunds; the next day does not.
  const onDeadline = Date.parse('2026-12-23T18:00:00Z') - 330 * 60 * 1000 // 23 Dec 18:00 IST
  const dayAfter = Date.parse('2026-12-24T09:00:00Z')
  assert.equal(artistWithdrawRefundTerms(show, onDeadline).full, true)
  assert.equal(artistWithdrawRefundTerms(show, dayAfter).full, false)
  for (const now of [NOW, onDeadline, dayAfter]) {
    const terms = artistWithdrawRefundTerms(show, now)
    const d = artistRefundDecision({ row: paidBuyIn, trigger: 'artist_withdrew', eventDate: show, now })
    assert.equal(d.refund, terms.full)
  }
  assert.equal(artistWithdrawRefundTerms(null, NOW).full, false)
})
test('B2-B: organiser push names the artist, same title both ways, says where the money goes', () => {
  const yes = artistWithdrewOrganiserPush('Mausami', 'Open Mic', 500, true)
  const no = artistWithdrewOrganiserPush('Mausami', 'Open Mic', 500, false)
  assert.equal(yes.title, no.title)
  assert.match(yes.title, /Mausami/)
  assert.match(yes.body, /back to them in full from your Razorpay account/)
  assert.match(no.body, /stays with you/)
  assert.doesNotMatch(yes.body + no.body, /15/)
})

console.log(`\n${passed} passed`)
