// B4 part 2 (23 Dec 2026, Hitesh) - date, time or city changed: full refund
// offer (fee included), reason schedule_changed. Pure rule in
// src/lib/venue-change-refund.ts (extends the venue-change offer).
//   npx tsx scripts/schedule-change-refund.test.ts
import assert from 'node:assert/strict'
import { eventStartInstant } from '../src/lib/refund-policy'
import {
  SCHEDULE_CHANGE_REFUND_REASON,
  agreedScheduleBackfill,
  agreedScheduleOf,
  holderRefundOffer,
  holderRefundReason,
  scheduleChangeKind,
  scheduleChangePush,
  scheduleRefundConfirmMessage,
  scheduleChangeRefundOffer,
  venueChangeRefundAmount,
} from '../src/lib/venue-change-refund'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const M = 60 * 1000
const H = 60 * M
const AGREED = new Date('2027-01-30T12:30:00Z') // 30 Jan, 6:00 PM IST
const NOW = new Date('2027-01-10T10:00:00Z')
const CHANGED = new Date('2027-01-09T10:00:00Z')
const base = {
  bookingStatus: 'CONFIRMED',
  checkedInAt: null,
  agreedStartAt: AGREED,
  agreedCity: 'Pune',
  eventCity: 'Pune',
  lastChangeAt: CHANGED,
  now: NOW,
}
const plus = (ms: number) => new Date(AGREED.getTime() + ms)

test('reason is schedule_changed', () => {
  assert.equal(SCHEDULE_CHANGE_REFUND_REASON, 'schedule_changed')
})

test('29 minutes: no offer (push only); 30 minutes either way: offer', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(29 * M) }).open, false)
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(-29 * M) }).open, false)
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(30 * M) }).open, true)
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(-30 * M) }).open, true)
  assert.equal(scheduleChangeKind({ startAt: AGREED, city: 'Pune' }, { startAt: plus(29 * M), city: 'Pune' }), 'push_only')
  assert.equal(scheduleChangeKind({ startAt: AGREED, city: 'Pune' }, { startAt: plus(30 * M), city: 'Pune' }), 'offer')
  assert.equal(scheduleChangeKind({ startAt: AGREED, city: 'Pune' }, { startAt: AGREED, city: 'Pune' }), 'none')
})

test('date change (a day later, same time): offer', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(24 * H) }).open, true)
})

test('city only: offer; same city in another case/spaces: not a change', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: AGREED, eventCity: 'Mumbai' }).open, true)
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: AGREED, eventCity: ' pune ' }).open, false)
  assert.equal(scheduleChangeKind({ startAt: AGREED, city: 'Pune' }, { startAt: AGREED, city: 'Mumbai' }), 'offer')
})

test('changed back to the agreed values: closed', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: AGREED, eventCity: 'Pune' }).open, false)
})

test('kept: agreed = the new values, so closed', () => {
  const next = plus(25 * H)
  assert.equal(scheduleChangeRefundOffer({ ...base, agreedStartAt: next, agreedCity: 'Mumbai', eventStart: next, eventCity: 'Mumbai' }).open, false)
})

test('checked in, or not CONFIRMED: closed', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: plus(2 * H), checkedInAt: NOW }).open, false)
  for (const s of ['PENDING', 'CANCELLED', 'REFUNDED']) {
    assert.equal(scheduleChangeRefundOffer({ ...base, bookingStatus: s, eventStart: plus(2 * H) }).open, false, s)
  }
})

test('24 h cut-off before the NEW start (change made early)', () => {
  const start = plus(2 * H)
  const cutoff = new Date(start.getTime() - 24 * H)
  const o = scheduleChangeRefundOffer({ ...base, eventStart: start, now: new Date(cutoff.getTime() - 1) })
  assert.deepEqual(o, { open: true, kind: 'schedule_changed', until: cutoff })
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: start, now: cutoff }).open, false)
})

test('late change (inside 24 h of the new start): open until the new start', () => {
  const start = plus(2 * H)
  const lateChange = new Date(start.getTime() - 5 * H)
  const o = scheduleChangeRefundOffer({ ...base, eventStart: start, lastChangeAt: lateChange, now: new Date(start.getTime() - 1 * H) })
  assert.deepEqual(o, { open: true, kind: 'schedule_changed', until: start })
  assert.equal(scheduleChangeRefundOffer({ ...base, eventStart: start, lastChangeAt: lateChange, now: start }).open, false)
})

test('old booking with null agreed values: no offer until backfilled; backfill = the OLD values', () => {
  assert.equal(scheduleChangeRefundOffer({ ...base, agreedStartAt: null, agreedCity: null, eventStart: plus(48 * H) }).open, false)
  const old = { startAt: AGREED, city: 'Pune' }
  assert.deepEqual(agreedScheduleBackfill({ agreedStartAt: null, agreedCity: null }, old), { agreedStartAt: AGREED, agreedCity: 'Pune' })
  assert.equal(agreedScheduleBackfill({ agreedStartAt: plus(H), agreedCity: 'Goa' }, old), null)
  const filled = agreedScheduleBackfill({ agreedStartAt: null, agreedCity: null }, old)!
  assert.equal(scheduleChangeRefundOffer({ ...base, ...filled, eventStart: plus(48 * H) }).open, true)
})

test('amount: everything paid online incl. fee; pay at entry / free: nothing', () => {
  assert.equal(venueChangeRefundAmount({ totalAmount: 520, paymentMethod: 'ONLINE' }), 520)
  assert.equal(venueChangeRefundAmount({ totalAmount: 520, paymentMethod: 'AT_ENTRY' }), 0)
  assert.equal(venueChangeRefundAmount({ totalAmount: 0, paymentMethod: 'NONE' }), 0)
})

test('set at booking: the event start instant and venue city (no venue: null city)', () => {
  const ev = { date: '2027-01-30T00:00:00.000Z', startTime: '18:00', venue: { city: 'Pune' } }
  assert.deepEqual(agreedScheduleOf(ev), { agreedStartAt: eventStartInstant(ev.date, '18:00'), agreedCity: 'Pune' })
  assert.equal(agreedScheduleOf({ ...ev, venue: null }).agreedCity, null)
})

test('push: one line with the offer and its deadline; push only for a small move; guests told the true reason', () => {
  const from = new Date('2027-01-30T12:30:00Z') // 30 Jan, 6:00 PM IST
  const to = new Date('2027-01-31T13:30:00Z') // 31 Jan, 7:00 PM IST
  const until = new Date(to.getTime() - 24 * H)
  assert.equal(
    scheduleChangePush({ eventTitle: 'Open Mic', from, to, until }).body,
    'Open Mic moved from 30 Jan, 6:00 PM to 31 Jan, 7:00 PM. Keep your ticket or get a full refund by 30 Jan, 7:00 PM.',
  )
  assert.equal(scheduleChangePush({ eventTitle: 'Open Mic', from, to: new Date(from.getTime() + 15 * M), until: null }).body, 'Open Mic moved from 30 Jan, 6:00 PM to 30 Jan, 6:15 PM.')
  assert.equal(scheduleChangePush({ eventTitle: 'Open Mic', from, to: from, fromCity: 'Pune', toCity: 'Mumbai', until }).body, 'Open Mic moved to Mumbai. Keep your ticket or get a full refund by 30 Jan, 7:00 PM.')
  assert.match(scheduleChangePush({ eventTitle: 'Open Mic', from, to, until, guest: true }).body, /^Open Mic moved from 30 Jan, 6:00 PM to 31 Jan, 7:00 PM\. The person who booked/)
})

test('organiser confirm line', () => {
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
  assert.equal(scheduleRefundConfirmMessage(12, 6240, inr), '12 bookings will be offered a full refund (up to ₹6,240, from your Razorpay account).')
  assert.equal(scheduleRefundConfirmMessage(1, 520, inr), '1 booking will be offered a full refund (up to ₹520, from your Razorpay account).')
})

test('ticket card: venue change wins; else the schedule offer; checked in: nothing', () => {
  const ev = { date: '2027-02-01T00:00:00.000Z', startTime: '19:00', updatedAt: CHANGED, venue: { city: 'Pune' } }
  const start = eventStartInstant(ev.date, ev.startTime)
  const b = { status: 'CONFIRMED', createdAt: '2026-12-01T10:00:00Z', checkedInAt: null, agreedStartAt: new Date(start.getTime() - 24 * H), agreedCity: 'Pune' }
  const s = holderRefundOffer({ booking: b, event: ev, venueBookings: [], now: NOW })
  assert.equal(s.kind, 'schedule_changed')
  assert.equal(holderRefundReason(s), 'schedule_changed')
  const lost = [{ status: 'CANCELLED', confirmedAt: '2026-11-20T10:00:00Z', venueId: 'v1' }]
  const v = holderRefundOffer({ booking: b, event: ev, venueBookings: lost, now: NOW })
  assert.equal(v.kind, 'venue_lost')
  assert.equal(holderRefundReason(v), 'venue_changed')
  assert.equal(holderRefundOffer({ booking: { ...b, checkedInAt: NOW }, event: ev, venueBookings: lost, now: NOW }).open, false)
  assert.equal(holderRefundOffer({ booking: { ...b, agreedStartAt: start }, event: ev, venueBookings: [], now: NOW }).open, false)
})

console.log(`\n${passed} passed.`)
