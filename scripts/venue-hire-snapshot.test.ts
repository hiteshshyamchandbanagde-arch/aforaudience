// BUG-2612-047 - self-tests for src/lib/venue-hire-snapshot.ts and the
// owner card's rate maths reading the stored snapshot.
//   npx tsx scripts/venue-hire-snapshot.test.ts
import assert from 'node:assert/strict'
import {
  venueHireSnapshot,
  hireHoursAndRate,
  pendingHireUpdate,
  timesChangedAfterAcceptance,
} from '../src/lib/venue-hire-snapshot'
import { rateMaths } from '../src/lib/venue-pending-card'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const HOURLY = { rateType: 'HOURLY', hourlyRate: 2000, dailyRate: null, minDurationHours: null }
const DAILY = { rateType: 'DAILY', hourlyRate: null, dailyRate: 8000, minDurationHours: null }
const FLEX = { rateType: 'FLEXIBLE', hourlyRate: null, dailyRate: null, minDurationHours: null }

test('QA case: 18:00-21:01 at ₹2,000/hr stores 3 hr and the rate', () => {
  assert.deepEqual(venueHireSnapshot(HOURLY, '18:00', '21:01'), {
    agreedRateType: 'HOURLY', durationHours: 3, durationDays: null, snapshotHourlyRate: 2000, snapshotDailyRate: null,
  })
})

test('hourly edge cases: exact hours, 1 min over, past the grace, overnight', () => {
  assert.equal(venueHireSnapshot(HOURLY, '18:00', '21:00').durationHours, 3)
  assert.equal(venueHireSnapshot(HOURLY, '18:00', '21:01').durationHours, 3)
  assert.equal(venueHireSnapshot(HOURLY, '18:00', '21:10').durationHours, 3.5)
  assert.equal(venueHireSnapshot(HOURLY, '22:00', '01:00').durationHours, 3)
  assert.equal(venueHireSnapshot(HOURLY, '22:00', '01:20').durationHours, 3.5)
  assert.equal(venueHireSnapshot({ ...HOURLY, minDurationHours: 4 }, '18:00', '21:00').durationHours, 4)
  assert.equal(venueHireSnapshot(HOURLY, '', '21:00').durationHours, null)
})

test('DAILY stores days and the daily rate; FLEXIBLE stores nothing', () => {
  assert.deepEqual(venueHireSnapshot(DAILY, '18:00', '21:01', 2), {
    agreedRateType: 'DAILY', durationHours: null, durationDays: 2, snapshotHourlyRate: null, snapshotDailyRate: 8000,
  })
  assert.deepEqual(venueHireSnapshot(FLEX, '18:00', '21:01'), {
    agreedRateType: null, durationHours: null, durationDays: null, snapshotHourlyRate: null, snapshotDailyRate: null,
  })
})

test('the stored snapshot wins over a recompute; old NULL rows recompute', () => {
  // venue rate changed to 2500 after the request: the card keeps 2000
  const venue = { ...HOURLY, hourlyRate: 2500 }
  assert.deepEqual(hireHoursAndRate({ amount: 6000, durationHours: 3, snapshotHourlyRate: 2000 }, venue, '18:00', '22:00'), { hours: 3, rate: 2000, fromSnapshot: true })
  assert.deepEqual(hireHoursAndRate({ amount: 6000 }, venue, '18:00', '21:01'), { hours: 3, rate: 2500, fromSnapshot: false })
})

test('owner card shows the stored hours and rate', () => {
  const base = { date: '27 Dec 2026', startTime: '18:00', endTime: '21:01', rateType: 'HOURLY', hourlyRate: 2500, amount: 6000 }
  assert.equal(rateMaths({ ...base, durationHours: 3, snapshotHourlyRate: 2000 }), '3 hr × ₹2,000 = ₹6,000')
  // the QA row: NULL snapshot, 18:00-21:01 -> 3 hr (was 3.5 hr)
  assert.equal(rateMaths({ ...base, hourlyRate: 2000, amount: 7000 }), '3 hr × ₹2,000 = ₹7,000')
})

test('pending request follows edited event times', () => {
  const pending = { status: 'PENDING', directPayStatus: null, amount: 6000, agreedRateType: 'HOURLY', durationHours: 3, snapshotHourlyRate: 2000 }
  assert.deepEqual(pendingHireUpdate(pending, HOURLY, '18:00', '22:00'), { durationHours: 4, snapshotHourlyRate: 2000, agreedRateType: 'HOURLY', amount: 8000 })
  // a hand-typed offer (not hours x rate) keeps its amount
  assert.deepEqual(pendingHireUpdate({ ...pending, amount: 5000 }, HOURLY, '18:00', '22:00'), { durationHours: 4, snapshotHourlyRate: 2000, agreedRateType: 'HOURLY', amount: 5000 })
  // same hours: nothing to do
  assert.equal(pendingHireUpdate(pending, HOURLY, '18:00', '21:03'), null)
  // old NULL row gets its snapshot filled
  assert.deepEqual(pendingHireUpdate({ status: 'PENDING', amount: 7000 }, HOURLY, '18:00', '21:01'), { durationHours: 3, snapshotHourlyRate: 2000, agreedRateType: 'HOURLY', amount: 7000 })
})

test('accepted request is never silently changed; the note shows instead', () => {
  const accepted = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', amount: 6000, agreedRateType: 'HOURLY', durationHours: 3, snapshotHourlyRate: 2000 }
  assert.equal(pendingHireUpdate(accepted, HOURLY, '18:00', '22:00'), null)
  assert.equal(pendingHireUpdate({ ...accepted, status: 'CONFIRMED', directPayStatus: null }, HOURLY, '18:00', '22:00'), null)
  assert.equal(timesChangedAfterAcceptance(accepted, HOURLY, '18:00', '22:00'), true)
  assert.equal(timesChangedAfterAcceptance(accepted, HOURLY, '18:00', '21:01'), false)
  assert.equal(timesChangedAfterAcceptance({ ...accepted, status: 'CONFIRMED', directPayStatus: null }, HOURLY, '18:00', '22:00'), true)
  // pending, cancelled, old NULL rows, DAILY: no note
  assert.equal(timesChangedAfterAcceptance({ ...accepted, directPayStatus: null }, HOURLY, '18:00', '22:00'), false)
  assert.equal(timesChangedAfterAcceptance({ ...accepted, status: 'CANCELLED' }, HOURLY, '18:00', '22:00'), false)
  assert.equal(timesChangedAfterAcceptance({ ...accepted, durationHours: null }, HOURLY, '18:00', '22:00'), false)
  assert.equal(timesChangedAfterAcceptance({ ...accepted, agreedRateType: 'DAILY' }, DAILY, '18:00', '22:00'), false)
})

test('S2 - rule change alone is not "times changed" (Read My Room: 18:00-21:01, accepted as 3.5 hr)', () => {
  const accepted = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', amount: 7000, agreedRateType: 'HOURLY', durationHours: 3.5, snapshotHourlyRate: 2000 }
  assert.equal(timesChangedAfterAcceptance(accepted, HOURLY, '18:00', '21:01'), false)
  assert.equal(timesChangedAfterAcceptance({ ...accepted, status: 'CONFIRMED', directPayStatus: 'PAID' }, HOURLY, '18:00', '21:01'), false)
  // a real time change is still flagged
  assert.equal(timesChangedAfterAcceptance(accepted, HOURLY, '18:00', '22:00'), true)
  assert.equal(timesChangedAfterAcceptance(accepted, HOURLY, '17:00', '21:01'), true)
  // owner changed the minimum since acceptance: not a times change either
  assert.equal(timesChangedAfterAcceptance({ ...accepted, durationHours: 3 }, { ...HOURLY, minDurationHours: 4 }, '18:00', '21:01'), false)
})

test('DAILY / FLEXIBLE are not touched by an edit', () => {
  assert.equal(pendingHireUpdate({ status: 'PENDING', amount: 8000, agreedRateType: 'DAILY' }, DAILY, '18:00', '22:00'), null)
  assert.equal(pendingHireUpdate({ status: 'PENDING', amount: 8000 }, FLEX, '18:00', '22:00'), null)
})

console.log(`\n${passed} passed.`)
