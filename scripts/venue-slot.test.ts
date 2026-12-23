// B1 / 23 Dec 2026 - self-tests for src/lib/venue-slot.ts: venue slot
// overlap on real start/end instants (same day, past midnight,
// back-to-back), conflict lookup, refund wording for slot_conflict.
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes. The QA case (30 Jan 18:00-21:15 vs 18:00-01:30,
// both stored as fromDate = toDate = 30 Jan) is the first test.
//
//   npx tsx scripts/venue-slot.test.ts
import assert from 'node:assert/strict'
import {
  bookingWindow,
  cardSettled,
  CARD_POLL_MS,
  CARD_POLL_TRIES,
  candidateDateRange,
  findSlotConflict,
  onlineRefundCardLine,
  refundBlocksPaySteps,
  slotConflictRefundPush,
  windowsOverlap,
} from '../src/lib/venue-slot'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const day = '2027-01-30T00:00:00.000Z'
const b = (id: string, startTime: string, endTime: string, date = day) => ({ id, fromDate: date, toDate: date, event: { date, startTime, endTime } })

test('QA case: 18:00-21:15 confirmed vs 18:00-01:30 request on the same date overlaps', () => {
  const confirmed = b('c', '18:00', '21:15')
  const req = b('r', '18:00', '01:30')
  assert.equal(findSlotConflict(req, [confirmed])?.id, 'c')
})

test('the old date-only strict test missed it (fromDate < toDate is false for equal dates)', () => {
  const from = new Date(day).getTime()
  const to = new Date(day).getTime()
  assert.equal(from < to && from < to, false)
})

test('same day, later non-overlapping slot does not conflict', () => {
  assert.equal(findSlotConflict(b('r', '21:30', '23:00'), [b('c', '18:00', '21:15')]), null)
})

test('back-to-back (21:15 end, 21:15 start) is not an overlap', () => {
  assert.equal(findSlotConflict(b('r', '21:15', '23:00'), [b('c', '18:00', '21:15')]), null)
})

test('past midnight: 22:00-02:00 ends next day 02:00 IST', () => {
  const w = bookingWindow(b('x', '22:00', '02:00'))
  assert.equal(w.end - w.start, 4 * 3600_000)
})

test('past-midnight slot conflicts with next-day early slot', () => {
  const next = '2027-01-31T00:00:00.000Z'
  assert.equal(findSlotConflict(b('r', '01:00', '03:00', next), [b('c', '22:00', '02:00')])?.id, 'c')
  assert.equal(findSlotConflict(b('r', '02:00', '03:00', next), [b('c', '22:00', '02:00')]), null)
})

test('IST date stored as IST midnight lands on the same IST day', () => {
  const istMidnight = '2027-01-29T18:30:00.000Z'
  assert.deepEqual(bookingWindow(b('a', '18:00', '21:00', istMidnight)), bookingWindow(b('a', '18:00', '21:00')))
})

test('18:00 IST is 12:30 UTC', () => {
  assert.equal(new Date(bookingWindow(b('a', '18:00', '21:00')).start).toISOString(), '2027-01-30T12:30:00.000Z')
})

test('no event: whole IST days; same day conflicts, next day does not', () => {
  const noEv = (id: string, d: string) => ({ id, fromDate: d, toDate: d })
  assert.equal(findSlotConflict(noEv('r', day), [noEv('c', day)])?.id, 'c')
  assert.equal(findSlotConflict(noEv('r', '2027-01-31T00:00:00.000Z'), [noEv('c', day)]), null)
})

test('a booking never conflicts with itself', () => {
  const x = b('same', '18:00', '21:00')
  assert.equal(findSlotConflict(x, [x]), null)
})

test('missing end time takes the rest of the day', () => {
  const w = bookingWindow({ fromDate: day, toDate: day, event: { date: day, startTime: '18:00', endTime: '' } })
  assert.equal(w.end - w.start, 6 * 3600_000)
})

test('windowsOverlap basic', () => {
  assert.equal(windowsOverlap({ start: 0, end: 10 }, { start: 5, end: 15 }), true)
  assert.equal(windowsOverlap({ start: 0, end: 10 }, { start: 10, end: 15 }), false)
})

test('candidate range widens by two days each side', () => {
  const r = candidateDateRange({ fromDate: day, toDate: day })
  assert.equal(r.gte.toISOString(), '2027-01-28T00:00:00.000Z')
  assert.equal(r.lte.toISOString(), '2027-02-01T00:00:00.000Z')
})

test('slot_conflict push gives the reason and the amount', () => {
  const p = slotConflictRefundPush('Open Mic Hall', 1_500_000)
  assert.match(p.body, /slot was already booked/)
  assert.match(p.body, /15,000/)
  assert.match(p.body, /refunded in full/)
})

test('card line: slot_conflict refund in progress, not awaiting payment', () => {
  assert.equal(onlineRefundCardLine({ onlineRefundStatus: 'PENDING', onlineRefundReason: 'slot_conflict', onlineRefundOwedPaise: 1_500_000 }), 'Refund of ₹15,000 in progress — slot already booked')
  assert.equal(onlineRefundCardLine({ onlineRefundStatus: 'PROCESSED', onlineRefundReason: 'owner_cancelled', onlineRefundOwedPaise: 100_00 }), 'Refund of ₹100 done')
  assert.equal(onlineRefundCardLine({ onlineRefundStatus: null }), null)
})

test('a refunded/refunding booking blocks every pay step', () => {
  assert.equal(refundBlocksPaySteps({ onlineRefundStatus: 'PENDING', onlineRefundReason: 'slot_conflict' }), true)
  assert.equal(refundBlocksPaySteps({ onlineRefundStatus: 'FAILED' }), true)
  assert.equal(refundBlocksPaySteps({ onlineRefundStatus: null }), false)
})

test('card poll: settled once confirmed, cancelled or refunding; not while waiting', () => {
  assert.equal(cardSettled({ directPayStatus: 'AWAITING_PAYMENT' }), false)
  assert.equal(cardSettled({ directPayStatus: 'PAID_MARKED', onlineRefundStatus: null }), false)
  assert.equal(cardSettled({ directPayStatus: 'CONFIRMED' }), true)
  assert.equal(cardSettled({ directPayStatus: 'AWAITING_PAYMENT', onlineRefundStatus: 'PENDING' }), true)
  assert.equal(cardSettled(null), false)
  assert.equal(CARD_POLL_MS * CARD_POLL_TRIES, 30_000)
})

console.log(`\n${passed} passed`)
