// R3 / GEN-2612-024 (22 Dec 2026) - self-tests for src/lib/venue-online-pay.ts:
// who can pay online (flag × owner connection × booking state), amount =
// stored snapshot total (BUG-2612-047), order body (no fee), webhook mapping
// for venue bookings, capture outcome and the refund decision table.
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes.
//
//   npx tsx scripts/venue-online-pay.test.ts
import assert from 'node:assert/strict'
import {
  MIN_ORDER_PAISE,
  buildVenueOrderBody,
  captureOutcome,
  isPaidOnline,
  paidOnlineOrganiserPush,
  paidOnlineOwnerPush,
  payOnlineDecision,
  venueAmountPaise,
  venueBookingIdFromWebhook,
  venueRefundDecision,
  venueRefundPush,
  venueWebhookMatches,
} from '../src/lib/venue-online-pay'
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
const awaiting = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', expiresAt: new Date(NOW + 3600_000), amount: 7500 }

// --- who can pay online -----------------------------------------------------
test('flag OFF -> never (whatever the connection)', () => {
  assert.deepEqual(payOnlineDecision({ flagOn: false, connection: conn, booking: awaiting, now: NOW }), { ok: false, reason: 'flag_off' })
})
test('owner not connected / revoked / needs reconnect / no public token -> not_connected', () => {
  for (const c of [null, { ...conn, status: 'REVOKED' }, { ...conn, status: 'NEEDS_RECONNECT' }, { ...conn, publicToken: null }, { ...conn, razorpayAccountId: '' }]) {
    assert.deepEqual(payOnlineDecision({ flagOn: true, connection: c, booking: awaiting, now: NOW }), { ok: false, reason: 'not_connected' })
  }
})
test('flag ON + connected + accepted & awaiting payment -> ok with the stored total in paise', () => {
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: awaiting, now: NOW }), { ok: true, amountPaise: 750000 })
})
test('not yet accepted (no direct step), marked paid, confirmed, cancelled, expired step -> not_awaiting', () => {
  for (const d of [null, 'PAID_MARKED', 'CONFIRMED', 'CANCELLED', 'EXPIRED']) {
    assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, directPayStatus: d }, now: NOW }), { ok: false, reason: 'not_awaiting' })
  }
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, status: 'CANCELLED' }, now: NOW }), { ok: false, reason: 'not_awaiting' })
})
test('owner-set payment deadline (GEN-2612-023) still applies: past expiresAt -> expired', () => {
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, expiresAt: new Date(NOW - 1) }, now: NOW }), { ok: false, reason: 'expired' })
  // exactly at the deadline is still payable (same rule as isDirectPayExpired: now > expiresAt)
  assert.equal(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, expiresAt: new Date(NOW) }, now: NOW }).ok, true)
  // no deadline stored -> payable
  assert.equal(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, expiresAt: null }, now: NOW }).ok, true)
})
test('already paid online -> already_paid (no second order)', () => {
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, onlinePaidAt: new Date(NOW) }, now: NOW }), { ok: false, reason: 'already_paid' })
})
test('amount under ₹1 or zero -> bad_amount', () => {
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, amount: 0 }, now: NOW }), { ok: false, reason: 'bad_amount' })
  assert.deepEqual(payOnlineDecision({ flagOn: true, connection: conn, booking: { ...awaiting, amount: 0.5 }, now: NOW }), { ok: false, reason: 'bad_amount' })
  assert.equal(MIN_ORDER_PAISE, 100)
})

// --- amount -----------------------------------------------------------------
test('venueAmountPaise = stored total × 100, rounded; junk -> 0', () => {
  assert.equal(venueAmountPaise(7500), 750000)
  assert.equal(venueAmountPaise(1234.56), 123456)
  assert.equal(venueAmountPaise(0.1 + 0.2), 30)
  for (const v of [0, -5, NaN, Infinity, null, undefined]) assert.equal(venueAmountPaise(v as number), 0)
})
test('order body: amount, INR, receipt <= 40, venueBookingId in notes, NO transfers (no AFA fee)', () => {
  const id = 'c'.repeat(45)
  const body = buildVenueOrderBody({ venueBookingId: id, amountPaise: 750000, eventId: 'evt_1' })
  assert.equal(body.amount, 750000)
  assert.equal(body.currency, 'INR')
  assert.ok(body.receipt.length <= 40)
  assert.equal(body.notes.venueBookingId, id)
  assert.equal(body.notes.kind, 'venue_hire')
  assert.equal(body.notes.eventId, 'evt_1')
  assert.equal('transfers' in body, false)
  assert.equal(buildVenueOrderBody({ venueBookingId: 'vb1', amountPaise: 100 }).notes.eventId, undefined)
})

// --- webhook mapping --------------------------------------------------------
const captured = {
  event: 'payment.captured',
  account_id: 'acc_TxVEuRQ7UcKdtM',
  payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 750000, notes: { kind: 'venue_hire', venueBookingId: 'vb1' } } } },
}
const refunded = {
  event: 'refund.processed',
  account_id: 'acc_TxVEuRQ7UcKdtM',
  payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 750000, notes: { venueBookingId: 'vb1', reason: 'event_cancelled' } } } },
}
test('venueBookingIdFromWebhook: payment notes, refund notes; ticket payments -> null', () => {
  assert.equal(venueBookingIdFromWebhook(captured), 'vb1')
  assert.equal(venueBookingIdFromWebhook(refunded), 'vb1')
  assert.equal(venueBookingIdFromWebhook({ event: 'payment.captured', payload: { payment: { entity: { id: 'p', notes: { bookingId: 'b1' } } } } }), null)
  assert.equal(venueBookingIdFromWebhook({}), null)
  assert.equal(venueBookingIdFromWebhook({ payload: { payment: { entity: { notes: { venueBookingId: '' } } } } }), null)
})
test('venue webhook maps through the shared partner mapper (captured / refunded)', () => {
  const c = mapPartnerWebhook(captured)
  assert.equal(c.kind, 'captured')
  const r = mapPartnerWebhook(refunded)
  assert.equal(r.kind, 'refunded')
})
test('venueWebhookMatches: account + order (+ payment for refunds) must match; no order stored -> no', () => {
  const vb = { onlineAccountId: 'acc_TxVEuRQ7UcKdtM', onlineOrderId: 'order_1', onlinePaymentId: 'pay_1' }
  assert.equal(venueWebhookMatches({ kind: 'captured', accountId: 'acc_TxVEuRQ7UcKdtM', orderId: 'order_1' }, vb), true)
  assert.equal(venueWebhookMatches({ kind: 'captured', accountId: 'acc_OTHER', orderId: 'order_1' }, vb), false)
  assert.equal(venueWebhookMatches({ kind: 'captured', accountId: 'acc_TxVEuRQ7UcKdtM', orderId: 'order_2' }, vb), false)
  assert.equal(venueWebhookMatches({ kind: 'captured', accountId: null, orderId: 'order_1' }, vb), true)
  assert.equal(venueWebhookMatches({ kind: 'refunded', accountId: 'acc_TxVEuRQ7UcKdtM', paymentId: 'pay_1' }, vb), true)
  assert.equal(venueWebhookMatches({ kind: 'refunded', accountId: 'acc_TxVEuRQ7UcKdtM', paymentId: 'pay_X' }, vb), false)
  assert.equal(venueWebhookMatches({ kind: 'captured', accountId: null, orderId: 'order_1' }, { ...vb, onlineOrderId: null }), false)
})

// --- capture outcome --------------------------------------------------------
test('captureOutcome: waiting -> confirm; same payment again -> already; cancelled/expired -> refund; wrong amount -> mismatch', () => {
  const cap = { paymentId: 'pay_1', amount: 750000 }
  assert.equal(captureOutcome({ directPayStatus: 'AWAITING_PAYMENT', onlineAmountPaise: 750000 }, cap), 'confirm')
  assert.equal(captureOutcome({ directPayStatus: 'PAID_MARKED', onlineAmountPaise: 750000 }, cap), 'confirm')
  assert.equal(captureOutcome({ directPayStatus: 'CONFIRMED', onlinePaymentId: 'pay_1', onlineAmountPaise: 750000 }, cap), 'already')
  assert.equal(captureOutcome({ directPayStatus: 'CONFIRMED', onlinePaymentId: null, onlineAmountPaise: 750000 }, cap), 'refund')
  assert.equal(captureOutcome({ directPayStatus: 'CANCELLED', onlineAmountPaise: 750000 }, cap), 'refund')
  assert.equal(captureOutcome({ directPayStatus: 'EXPIRED', onlineAmountPaise: 750000 }, cap), 'refund')
  assert.equal(captureOutcome({ directPayStatus: 'AWAITING_PAYMENT', onlineAmountPaise: 700000 }, cap), 'mismatch')
})

// --- refund decision table --------------------------------------------------
// One 7-day rule (24 Dec 2026) - changed expectation: "full for every
// trigger" became the rule below (the trigger used to be ignored).
const SHOW = new Date('2027-01-20T00:00:00Z')
const istAt = (d: string) => new Date(`${d}T12:00:00+05:30`)
const D8 = { showDate: SHOW, now: istAt('2027-01-12') }
const D7 = { showDate: SHOW, now: istAt('2027-01-13') }
const D6 = { showDate: SHOW, now: istAt('2027-01-14') }
test('refund decision: owner cancels / captured after cancel / slot conflict -> full at 8, 7, 6 days', () => {
  const paid = { onlinePaymentId: 'pay_1', onlineAmountPaise: 750000, onlineRefundStatus: null }
  for (const t of ['owner_cancelled', 'captured_after_cancel', 'slot_conflict'] as const) {
    for (const w of [D8, D7, D6]) assert.deepEqual(venueRefundDecision(paid, t, w), { refund: true, amountPaise: 750000 })
  }
})
test('refund decision: organiser cancels booking or whole event -> full at 8 and 7 days, none at 6', () => {
  const paid = { onlinePaymentId: 'pay_1', onlineAmountPaise: 750000, onlineRefundStatus: null }
  for (const t of ['organiser_cancelled', 'event_cancelled'] as const) {
    assert.deepEqual(venueRefundDecision(paid, t, D8), { refund: true, amountPaise: 750000 })
    assert.deepEqual(venueRefundDecision(paid, t, D7), { refund: true, amountPaise: 750000 })
    assert.deepEqual(venueRefundDecision(paid, t, D6), { refund: false, reason: 'no_refund_by_rule' })
  }
})
test('refund decision: not paid online -> none (direct refund line unchanged)', () => {
  assert.deepEqual(venueRefundDecision({ onlinePaymentId: null, onlineAmountPaise: 750000, onlineRefundStatus: null }, 'event_cancelled', D8), { refund: false, reason: 'not_paid_online' })
  assert.deepEqual(venueRefundDecision({ onlinePaymentId: 'pay_1', onlineAmountPaise: null, onlineRefundStatus: null }, 'owner_cancelled', D8), { refund: false, reason: 'not_paid_online' })
})
test('refund decision: idempotent - PENDING or PROCESSED -> none', () => {
  for (const s of ['PENDING', 'PROCESSED']) {
    assert.deepEqual(venueRefundDecision({ onlinePaymentId: 'pay_1', onlineAmountPaise: 750000, onlineRefundStatus: s }, 'event_cancelled', D8), { refund: false, reason: 'already_refunding' })
  }
})
test('isPaidOnline needs both the paid time and the payment id', () => {
  assert.equal(isPaidOnline({ onlinePaidAt: new Date(), onlinePaymentId: 'pay_1' }), true)
  assert.equal(isPaidOnline({ onlinePaidAt: new Date(), onlinePaymentId: null }), false)
  assert.equal(isPaidOnline({ onlinePaidAt: null, onlinePaymentId: 'pay_1' }), false)
  assert.equal(isPaidOnline({}), false)
})

// --- push wording (GEN-2612-020: name, venue, ₹ amount) -----------------------
test('pushes carry name, venue and the ₹ amount', () => {
  assert.match(paidOnlineOrganiserPush('Blue Room', 7500).body, /₹7,500 online for Blue Room/)
  const o = paidOnlineOwnerPush('Mausami Events', 'Blue Room', 7500)
  assert.match(o.body, /^Mausami Events paid ₹7,500 online for Blue Room/)
  assert.match(venueRefundPush('Blue Room', 750000).body, /₹7,500 .*Blue Room.*in full/)
})

// --- connect role (R1 routes reused for venue owners) -------------------------
test('parseConnectRole: only "venue" is venue; anything else stays organiser (R1 unchanged)', () => {
  assert.equal(parseConnectRole('venue'), 'venue')
  for (const v of [null, undefined, '', 'organiser', 'VENUE', 'admin']) assert.equal(parseConnectRole(v), 'organiser')
})
test('connectReturnPath: venue owner -> venue settings; organiser -> payouts (as R1)', () => {
  assert.equal(connectReturnPath('venue', 'connected'), '/dashboard/venue/edit?razorpay=connected')
  assert.equal(connectReturnPath('organiser', 'denied'), '/dashboard/organiser/payouts?razorpay=denied')
})

console.log(`\n${passed} passed`)
