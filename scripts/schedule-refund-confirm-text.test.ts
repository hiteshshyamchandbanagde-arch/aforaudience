// Batch 4 C2 item 2 (25 Dec 2026) - the organiser's confirm on the edit form
// (and the venue-move confirm) names tickets AND artists, never "0 bookings",
// with the most that can come back; no Razorpay line when nothing online can.
//   npx tsx scripts/schedule-refund-confirm-text.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'
import { scheduleRefundConfirmText } from '../src/lib/schedule-refund-confirm-text'
import { scheduleRefundConfirmMessage } from '../src/lib/venue-change-refund'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
const ed = en.organiserDashboard.editEvent

test('tickets and artists: "3 bookings and 2 artists", with the highest amount', () => {
  assert.equal(scheduleRefundConfirmText(ed, { count: 3, artists: 2, maxAmount: 2000 }, inr), '3 bookings and 2 artists will be offered a full refund (up to ₹2,000, from your Razorpay account).')
  assert.equal(scheduleRefundConfirmText(ed, { count: 1, artists: 1, maxAmount: 520 }, inr), '1 booking and 1 artist will be offered a full refund (up to ₹520, from your Razorpay account).')
})

test('artists alone: "2 artists", never "0 bookings"', () => {
  const text = scheduleRefundConfirmText(ed, { count: 0, artists: 2, maxAmount: 500 }, inr)
  assert.equal(text, '2 artists will be offered a full refund (up to ₹500, from your Razorpay account).')
  assert.doesNotMatch(text, /0 booking/)
})

test('nothing online can come back: no amount, no "from your Razorpay account"', () => {
  assert.equal(scheduleRefundConfirmText(ed, { count: 0, artists: 2, maxAmount: 0 }, inr), '2 artists will be offered a full refund.')
  assert.equal(scheduleRefundConfirmText(ed, { count: 2, artists: 0, maxAmount: 0 }, inr), '2 bookings will be offered a full refund.')
  assert.equal(scheduleRefundConfirmText(ed, { count: 2 }, inr), '2 bookings will be offered a full refund.')
})

test('server 409 line follows the same rule', () => {
  assert.equal(scheduleRefundConfirmMessage(0, 0, inr, 2), '2 artists will be offered a full refund.')
  assert.equal(scheduleRefundConfirmMessage(3, 2000, inr, 2), '3 bookings and 2 artists will be offered a full refund (up to ₹2,000, from your Razorpay account).')
})

test('the edit form uses it for the schedule confirm AND the venue-move (re-approval) confirm', () => {
  const page = readFileSync('src/app/dashboard/organiser/events/[id]/edit/page.tsx', 'utf8')
  assert.doesNotMatch(page, /scheduleRefundConfirmTemplate/)
  assert.ok((page.match(/scheduleRefundConfirmText\(ed, /g) ?? []).length >= 2)
})

console.log(`\n${passed} passed.`)
