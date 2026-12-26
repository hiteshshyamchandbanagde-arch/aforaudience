// BUG-2612-019 - self-tests for src/lib/venue-pending-card.ts. Run with tsx:
//
//   npx tsx scripts/venue-pending-card.test.ts
import assert from 'node:assert/strict'
import {
  pendingCardLine,
  rateMaths,
  capacityWarning,
  primaryAction,
  bookingDays,
  timeRange,
  splitNeedsResponse,
} from '../src/lib/venue-pending-card'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const hourly = { date: '27 Dec 2026', startTime: '20:00', endTime: '23:00', rateType: 'HOURLY', hourlyRate: 2500, dailyRate: null, amount: 7500 }

test('HOURLY 20:00–23:00 at ₹2,500: "3 hr × ₹2,500 = ₹7,500"', () => {
  assert.equal(rateMaths(hourly), '3 hr × ₹2,500 = ₹7,500')
})

test('full line: date · time range · rate maths', () => {
  // Batch 4 D item 3 (one clock style, 25 Dec 2026) - changed expectation: was '20:00–23:00'.
  assert.equal(pendingCardLine(hourly), '27 Dec 2026 · 8:00 pm – 11:00 pm · 3 hr × ₹2,500 = ₹7,500')
})

test('19:00–21:30 is 2.5 hr (half-hour billing helper)', () => {
  assert.equal(rateMaths({ ...hourly, startTime: '19:00', endTime: '21:30', amount: 6250 }), '2.5 hr × ₹2,500 = ₹6,250')
})

test('DAILY: N day(s) × ₹X', () => {
  const daily = { date: '27 Dec 2026', startTime: '10:00', endTime: '22:00', rateType: 'DAILY', hourlyRate: null, dailyRate: 8000, amount: 8000 }
  assert.equal(rateMaths(daily), '1 day × ₹8,000 = ₹8,000')
  assert.equal(rateMaths({ ...daily, days: 2, amount: 16000 }), '2 days × ₹8,000 = ₹16,000')
})

test('FLEXIBLE: just the amount', () => {
  assert.equal(rateMaths({ ...hourly, rateType: 'FLEXIBLE' }), '₹7,500')
})

test('no event times: no time range, amount only', () => {
  assert.equal(pendingCardLine({ ...hourly, startTime: null, endTime: null }), '27 Dec 2026 · ₹7,500')
  assert.equal(timeRange(null, '23:00'), null)
})

test('units can be translated', () => {
  assert.equal(rateMaths(hourly, { hr: 'घं', day: 'दिन', days: 'दिन' }), '3 घं × ₹2,500 = ₹7,500')
})

test('bookingDays is inclusive', () => {
  assert.equal(bookingDays('2026-12-27T00:00:00Z', '2026-12-27T00:00:00Z'), 1)
  assert.equal(bookingDays('2026-12-27T00:00:00Z', '2026-12-28T00:00:00Z'), 2)
})

test('capacity: 100 seats at an 80-capacity venue warns', () => {
  assert.equal(capacityWarning(100, 80), 'This event is selling 100 seats — your venue holds 80.')
})

test('capacity: 80/80 is fine, capacity unknown is no warning', () => {
  assert.equal(capacityWarning(80, 80), null)
  assert.equal(capacityWarning(100, null), null)
  assert.equal(capacityWarning(null, 80), null)
})

test('primary action: no UPI -> cash only first; UPI -> confirm', () => {
  assert.equal(primaryAction(false), 'CASH_ONLY')
  assert.equal(primaryAction(true), 'CONFIRM')
})

test('venue-requests order: waiting on the venue first, rest after, order kept', () => {
  const reqs = [
    { id: 'a', status: 'ACCEPTED', offers: [{ proposedBy: 'ORGANISER' }] },
    { id: 'b', status: 'PENDING', offers: [{ proposedBy: 'VENUE_OWNER' }] },
    { id: 'c', status: 'PENDING', offers: [{ proposedBy: 'ORGANISER' }] },
    { id: 'd', status: 'PENDING', offers: [] },
  ]
  const { needsResponse, rest } = splitNeedsResponse(reqs, 'VENUE_OWNER')
  assert.deepEqual(needsResponse.map((r) => r.id), ['c', 'd'])
  assert.deepEqual(rest.map((r) => r.id), ['a', 'b'])
  assert.equal(splitNeedsResponse(reqs, null).needsResponse.length, 0)
})

console.log(`\n${passed} passed`)
