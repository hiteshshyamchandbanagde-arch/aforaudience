// GEN-2612-023 (Hitesh, 22 Dec 2026) - the venue owner sets how long the
// organiser has to pay after accept (was hard-coded 48 h). Regression shape:
// on origin/qa paymentExpiresAt does not exist and both accept routes call
// directPayExpiresAt() (a flat 48 h), so this fails; on the branch it passes.
//
//   npx tsx scripts/venue-payment-deadline.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  paymentExpiresAt,
  endOfIstDay,
  istEventStartAt,
  normaliseVenuePaymentDeadline,
  VENUE_PAYMENT_DEADLINES,
} from '../src/lib/venue-direct-pay'
import { payWindowText, venueDirectAcceptPush, venueDealDirectAcceptPush } from '../src/lib/direct-pay-honesty'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const H = 60 * 60 * 1000
// 10:00 IST on 1 Jan 2027 = 04:30 UTC.
const accept = new Date('2027-01-01T04:30:00.000Z')
const farEvent = new Date('2027-02-01T14:30:00.000Z') // 20:00 IST, a month away

test('each fixed option: accept + window when the event is far away', () => {
  assert.equal(paymentExpiresAt(accept, 'HOURS_24', farEvent).getTime(), accept.getTime() + 24 * H)
  assert.equal(paymentExpiresAt(accept, 'HOURS_48', farEvent).getTime(), accept.getTime() + 48 * H)
  assert.equal(paymentExpiresAt(accept, 'DAYS_7', farEvent).getTime(), accept.getTime() + 7 * 24 * H)
})

test('EVENT_DAY: end of the event day in IST (23:59:59.999 IST)', () => {
  // 20:00 IST 1 Feb -> 23:59:59.999 IST 1 Feb = 18:29:59.999 UTC 1 Feb.
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', farEvent).toISOString(), '2027-02-01T18:29:59.999Z')
})

test('unknown / missing deadline falls back to the 48 h default', () => {
  for (const v of [undefined, null, '', 'WEEK', 48]) {
    assert.equal(normaliseVenuePaymentDeadline(v), 'HOURS_48', String(v))
    assert.equal(paymentExpiresAt(accept, v, farEvent).getTime(), accept.getTime() + 48 * H, String(v))
  }
  assert.deepEqual([...VENUE_PAYMENT_DEADLINES], ['HOURS_24', 'HOURS_48', 'DAYS_7', 'EVENT_DAY'])
})

test('event sooner than the window: the deadline is the event start', () => {
  const soon = new Date(accept.getTime() + 30 * H)
  assert.equal(paymentExpiresAt(accept, 'HOURS_48', soon).getTime(), soon.getTime())
  assert.equal(paymentExpiresAt(accept, 'DAYS_7', soon).getTime(), soon.getTime())
  assert.equal(paymentExpiresAt(accept, 'HOURS_24', soon).getTime(), accept.getTime() + 24 * H, '24 h ends first')
})

test('EVENT_DAY: never before 24 h from accept, unless the event starts sooner', () => {
  // Event at 23:00 IST tomorrow (2 Jan): end of that day is > 24 h away -> end of 2 Jan IST.
  const tomorrowLate = new Date('2027-01-02T17:30:00.000Z')
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', tomorrowLate).toISOString(), '2027-01-02T18:29:59.999Z')
  // Event at 08:00 IST tomorrow (< 24 h after a 10:00 accept) -> the event start.
  const tomorrowEarly = new Date('2027-01-02T02:30:00.000Z')
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', tomorrowEarly).getTime(), tomorrowEarly.getTime())
  // Event tonight at 20:00 IST -> the event start.
  const tonight = new Date('2027-01-01T14:30:00.000Z')
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', tonight).getTime(), tonight.getTime())
})

test('EVENT_DAY with no event / a past event: the 24 h floor; fixed options ignore it', () => {
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', null).getTime(), accept.getTime() + 24 * H)
  const past = new Date(accept.getTime() - H)
  assert.equal(paymentExpiresAt(accept, 'EVENT_DAY', past).getTime(), accept.getTime() + 24 * H)
  assert.equal(paymentExpiresAt(accept, 'HOURS_48', past).getTime(), accept.getTime() + 48 * H)
  assert.equal(paymentExpiresAt(accept, 'HOURS_48', 'not a date').getTime(), accept.getTime() + 48 * H)
})

test('IST day boundary: 00:10 IST belongs to that IST day, not the UTC one', () => {
  // 00:10 IST 5 Jan = 18:40 UTC 4 Jan. End of its IST day = 23:59:59.999 IST 5 Jan.
  assert.equal(endOfIstDay('2027-01-04T18:40:00.000Z').toISOString(), '2027-01-05T18:29:59.999Z')
  // 23:50 IST 5 Jan = 18:20 UTC 5 Jan -> same IST day end.
  assert.equal(endOfIstDay('2027-01-05T18:20:00.000Z').toISOString(), '2027-01-05T18:29:59.999Z')
  // Exactly 00:00 IST 6 Jan starts the next day.
  assert.equal(endOfIstDay('2027-01-05T18:30:00.000Z').toISOString(), '2027-01-06T18:29:59.999Z')
})

test('istEventStartAt: event date (UTC or IST midnight) + start time in IST', () => {
  // 5 Jan 2027 19:30 IST = 14:00 UTC.
  assert.equal(istEventStartAt('2027-01-05T00:00:00.000Z', '19:30').toISOString(), '2027-01-05T14:00:00.000Z')
  assert.equal(istEventStartAt('2027-01-04T18:30:00.000Z', '19:30').toISOString(), '2027-01-05T14:00:00.000Z')
  assert.equal(istEventStartAt('2027-01-05T00:00:00.000Z', null).toISOString(), '2027-01-04T18:30:00.000Z')
})

test('both accept routes compute expiresAt from the venue setting', () => {
  for (const f of ['src/app/api/venue-booking-requests/[id]/route.ts', 'src/app/api/venue-bookings/[id]/route.ts']) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /paymentExpiresAt\(new Date\(\), (request|booking)\.venue\.paymentDeadline, eventStart\)/, f)
    assert.match(src, /paymentDeadline/, f)
  }
})

test('accept push says the real deadline (IST), or the old 48 h line without one', () => {
  const d = new Date('2027-01-05T14:00:00.000Z') // 7:30 pm IST, 5 Jan
  assert.match(payWindowText(d), /^by 5 Jan.*7:30/i)
  assert.equal(payWindowText(null), 'within 48 hours')
  assert.match(venueDirectAcceptPush('Blue Room', 7500, d).body, /directly by 5 Jan/)
  assert.match(venueDealDirectAcceptPush('Blue Room', 7500, true, d).body, /owner by 5 Jan/)
})

console.log(`\n${passed} passed`)
