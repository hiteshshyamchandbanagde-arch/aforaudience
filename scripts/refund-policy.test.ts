// BUG-2609-086 - self-tests for the audience refund tiers in
// src/lib/refund-policy.ts, shared by PATCH /api/bookings/[id] (the real
// refund) and the My Tickets cancel sheet (the preview). Run with tsx:
//
//   npx tsx scripts/refund-policy.test.ts
import assert from 'node:assert/strict'
import { cancelSheetCopy, cancelSheetLines, CHECKED_IN_CANCEL_ERROR, computeRefund, eventStartInstant, isCheckedIn } from '../src/lib/refund-policy'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-10-07T06:00:00.000Z')
const daysOut = (d: number) => new Date(NOW.getTime() + d * DAY)
// Hitesh's 7 Oct booking: ₹1,000 ticket + ₹20 booking fee.
const PAID = { totalAmount: 1020, bookingFeeAmount: 20 }

test('[BUG-2609-086] 14+ days out: refund is paid minus the booking fee, fee is named as withheld', () => {
  assert.deepEqual(computeRefund(PAID, daysOut(30), NOW), { tier: '14plus', paid: 1020, refund: 1000, bookingFee: 20, feeWithheld: true })
})

test('exactly 14 days out is still the 14+ tier', () => {
  assert.equal(computeRefund(PAID, daysOut(14), NOW).tier, '14plus')
})

// B4 (23 Dec 2026) - changed expectation: the 50% tier used to be half of
// totalAmount (510, half the fee refunded). Hitesh decided a holder's cancel
// never refunds the fee, so it is half of (paid - fee) = 500, fee withheld.
test('[B4] just under 14 days out is the 50% tier, on the amount paid minus the booking fee', () => {
  const r = computeRefund(PAID, daysOut(13.99), NOW)
  assert.equal(r.tier, '50pct')
  assert.equal(r.refund, 500)
  assert.equal(r.feeWithheld, true)
})

test('[B4] 50% tier: no fee -> half of paid, nothing withheld; odd paise round to the paisa', () => {
  assert.deepEqual(computeRefund({ totalAmount: 250, bookingFeeAmount: 0 }, daysOut(10), NOW), { tier: '50pct', paid: 250, refund: 125, bookingFee: 0, feeWithheld: false })
  assert.equal(computeRefund({ totalAmount: 100.01, bookingFeeAmount: 0 }, daysOut(10), NOW).refund, 50.01)
  assert.equal(computeRefund({ totalAmount: 10, bookingFeeAmount: 20 }, daysOut(10), NOW).refund, 0)
})

test('[B4] 50% tier on the platform path equals the OAuth (connected account) refund for the same booking', () => {
  // OAuth refunds half of subtotal (= paid - fee); both paths must agree.
  const r = computeRefund({ totalAmount: 410, bookingFeeAmount: 10 }, daysOut(10), NOW)
  assert.equal(r.refund, 200)
  assert.equal(r.feeWithheld, true)
})

test('exactly 7 days out is the 50% tier; just under is no refund', () => {
  assert.equal(computeRefund(PAID, daysOut(7), NOW).tier, '50pct')
  const r = computeRefund(PAID, daysOut(6.99), NOW)
  assert.equal(r.tier, 'under7')
  assert.equal(r.refund, 0)
})

test('a show that has started is past, never "less than 7 days"', () => {
  assert.equal(computeRefund(PAID, NOW, NOW).tier, 'past')
  assert.equal(computeRefund(PAID, daysOut(-2), NOW).refund, 0)
})

test('a free ticket refunds nothing and withholds nothing', () => {
  assert.deepEqual(computeRefund({ totalAmount: 0, bookingFeeAmount: 0 }, daysOut(30), NOW), { tier: 'free', paid: 0, refund: 0, bookingFee: 0, feeWithheld: false })
})

test('no booking fee: 14+ tier refunds everything and names no withheld fee', () => {
  const r = computeRefund({ totalAmount: 250, bookingFeeAmount: 0 }, daysOut(30), NOW)
  assert.equal(r.refund, 250)
  assert.equal(r.feeWithheld, false)
})

test('the refund is never negative', () => {
  assert.equal(computeRefund({ totalAmount: 10, bookingFeeAmount: 20 }, daysOut(30), NOW).refund, 0)
})

// FIX-1 (24 Dec 2026) - changed expectation: this read getHours() in the
// machine's zone, so it baked in the setHours bug (passed only under IST).
// The start is 18:30 India time on the event's India day, in any zone.
test('eventStartInstant puts the start time on the event date, in India time', () => {
  const s = eventStartInstant('2026-12-04T13:00:00.000Z', '18:30')
  assert.equal(s.toISOString(), '2026-12-04T13:00:00.000Z')
})

// BUG-2612-053 - a pay-at-entry reservation of 2 x ₹99 (totalAmount 198)
// was shown as "Paid ₹198 · Refund ₹198" on the cancel sheet.
const AT_ENTRY = { totalAmount: 198, bookingFeeAmount: 0, paymentMethod: 'AT_ENTRY' }

test('BUG-2612-053: a pay-at-entry booking claims no payment and no refund', () => {
  for (const d of [30, 10, 2]) {
    const r = computeRefund(AT_ENTRY, daysOut(d), NOW)
    assert.deepEqual(r, { tier: 'atEntry', paid: 0, refund: 0, bookingFee: 0, feeWithheld: false }, `${d} days out`)
  }
})

test('BUG-2612-053: a pay-at-entry booking after the show is still past', () => {
  assert.equal(computeRefund(AT_ENTRY, daysOut(-1), NOW).tier, 'past')
  assert.equal(computeRefund(AT_ENTRY, daysOut(-1), NOW).paid, 0)
})

test('BUG-2612-053: ONLINE paid bookings keep the paid/refund numbers', () => {
  const r = computeRefund({ ...PAID, paymentMethod: 'ONLINE' }, daysOut(30), NOW)
  assert.equal(r.tier, '14plus')
  assert.equal(r.paid, PAID.totalAmount)
  assert.equal(cancelSheetCopy(r), 'refund')
  // A legacy row with no paymentMethod behaves as before.
  assert.equal(cancelSheetCopy(computeRefund({ ...PAID, paymentMethod: 'NONE' }, daysOut(10), NOW)), 'refund')
})

test('BUG-2612-053: the cancel sheet copy chooser', () => {
  assert.equal(cancelSheetCopy(computeRefund(AT_ENTRY, daysOut(10), NOW)), 'atEntry')
  assert.equal(cancelSheetCopy(computeRefund({ totalAmount: 0, bookingFeeAmount: 0, paymentMethod: 'NONE' }, daysOut(10), NOW)), 'free')
  // Under 7 days a paid ticket still shows Paid / Refund ₹0 (it was paid).
  assert.equal(cancelSheetCopy(computeRefund(PAID, daysOut(2), NOW)), 'refund')
})

test('FIX-1: FREE keeps its Paid line (reads Free), no Refund line; pay at entry shows only the nothing-paid line', () => {
  const free = computeRefund({ totalAmount: 0, bookingFeeAmount: 0, paymentMethod: 'NONE' }, daysOut(10), NOW)
  assert.deepEqual(cancelSheetLines(free), ['paid', 'nothing-paid'])
  // Free stays free under 7 days out too: still no Refund line.
  assert.deepEqual(cancelSheetLines(computeRefund({ totalAmount: 0, bookingFeeAmount: 0, paymentMethod: 'NONE' }, daysOut(2), NOW)), ['paid', 'nothing-paid'])
  assert.deepEqual(cancelSheetLines(computeRefund(AT_ENTRY, daysOut(10), NOW)), ['nothing-paid'])
  assert.ok(!cancelSheetLines(computeRefund(AT_ENTRY, daysOut(10), NOW)).includes('paid'))
  const paid = cancelSheetLines(computeRefund(PAID, daysOut(10), NOW))
  assert.deepEqual(paid, ['paid', 'refund', 'fee']) // B4 - the 50% tier names the kept fee
  assert.deepEqual(cancelSheetLines(computeRefund(PAID, daysOut(2), NOW)), ['paid', 'refund'])
})

test('[B4] a checked-in ticket (scan or organiser mark) blocks the buyer cancel', () => {
  assert.equal(isCheckedIn({ checkedInAt: new Date(), attendance: 'RESERVED' }), true)
  assert.equal(isCheckedIn({ checkedInAt: '2026-12-23T18:00:00Z' }), true)
  assert.equal(isCheckedIn({ checkedInAt: null, attendance: 'ATTENDED' }), true)
  assert.equal(isCheckedIn({ checkedInAt: null, attendance: 'RESERVED' }), false)
  assert.equal(isCheckedIn({ checkedInAt: null, attendance: 'NO_SHOW' }), false)
  assert.equal(CHECKED_IN_CANCEL_ERROR, 'This ticket has already been checked in.')
})

console.log(`\n${passed} passed.`)
