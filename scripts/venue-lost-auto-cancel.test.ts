// B4 C (23 Dec 2026) - boundaries of src/lib/venue-lost-auto-cancel.ts.
//   npx tsx scripts/venue-lost-auto-cancel.test.ts
import assert from 'node:assert/strict'
import { AUTO_CANCEL_REASON, CRON_INTERVAL_MS, autoCancelReminderPush, remindersSentBefore, venueLostAt, venueLostAutoCancelAt, venueLostAutoCancelDecision } from '../src/lib/venue-lost-auto-cancel'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const H = 60 * 60 * 1000
const D = 24 * H
const START = new Date('2027-01-30T13:30:00Z')
const before = (ms: number) => new Date(START.getTime() - ms)
const lostRow = (cancelledAt: Date) => ({ status: 'CANCELLED', confirmedAt: '2026-11-01T10:00:00Z', cancelledAt })

test('venue lost early: deadline is exactly 7 days before the show', () => {
  assert.equal(venueLostAutoCancelAt(START, before(30 * D)).getTime(), before(7 * D).getTime())
  assert.equal(venueLostAutoCancelAt(START, before(7 * D)).getTime(), before(7 * D).getTime())
})

test('venue lost under 7 days out: 48 h grace', () => {
  const lost = before(6 * D)
  assert.equal(venueLostAutoCancelAt(START, lost).getTime(), lost.getTime() + 48 * H)
})

test('late loss grace never runs past 24 h before the show', () => {
  assert.equal(venueLostAutoCancelAt(START, before(60 * H)).getTime(), before(24 * H).getTime())
  assert.equal(venueLostAutoCancelAt(START, before(72 * H)).getTime(), before(24 * H).getTime())
  assert.equal(venueLostAutoCancelAt(START, before(73 * H)).getTime(), before(25 * H).getTime())
})

test('cancel at the deadline, not a millisecond before', () => {
  const rows = [lostRow(before(30 * D))]
  const base = { eventStatus: 'PUBLISHED', eventStart: START, venueBookings: rows, remindersSent: [3, 1] }
  assert.equal(venueLostAutoCancelDecision({ ...base, now: new Date(before(7 * D).getTime() - 1) }).action, 'none')
  assert.equal(venueLostAutoCancelDecision({ ...base, now: before(7 * D) }).action, 'cancel')
  assert.equal(venueLostAutoCancelDecision({ ...base, now: before(2 * D) }).action, 'cancel')
})

test('never after the show started, never twice (CANCELLED), never COMPLETED', () => {
  const rows = [lostRow(before(30 * D))]
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'PUBLISHED', eventStart: START, venueBookings: rows, now: START }).action, 'none')
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'CANCELLED', eventStart: START, venueBookings: rows, now: before(2 * D) }).action, 'none')
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'COMPLETED', eventStart: START, venueBookings: rows, now: before(2 * D) }).action, 'none')
})

test('never an event that never had a confirmed venue booking, or got a new venue', () => {
  const now = before(2 * D)
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'PUBLISHED', eventStart: START, venueBookings: [], now }).action, 'none')
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'PUBLISHED', eventStart: START, venueBookings: [{ status: 'CANCELLED', confirmedAt: null, cancelledAt: before(30 * D) }], now }).action, 'none')
  assert.equal(venueLostAutoCancelDecision({ eventStatus: 'PUBLISHED', eventStart: START, venueBookings: [lostRow(before(30 * D)), { status: 'CONFIRMED', confirmedAt: before(20 * D) }], now }).action, 'none')
})

test('reminders 3 days and 1 day before the deadline, each once', () => {
  const rows = [lostRow(before(30 * D))]
  const deadline = before(7 * D).getTime()
  const at = (ms: number) => new Date(deadline - ms)
  const base = { eventStatus: 'PUBLISHED', eventStart: START, venueBookings: rows }
  assert.equal(venueLostAutoCancelDecision({ ...base, now: at(3 * D + 1) }).action, 'none')
  assert.deepEqual(venueLostAutoCancelDecision({ ...base, now: at(3 * D) }), { action: 'remind', daysLeft: 3, at: new Date(deadline) })
  assert.equal(venueLostAutoCancelDecision({ ...base, now: at(3 * D), remindersSent: [3] }).action, 'none')
  assert.deepEqual(venueLostAutoCancelDecision({ ...base, now: at(1 * D), remindersSent: [3] }), { action: 'remind', daysLeft: 1, at: new Date(deadline) })
  assert.equal(venueLostAutoCancelDecision({ ...base, now: at(1 * D), remindersSent: [3, 1] }).action, 'none')
})

test('venueLostAt is the latest cancel of a once-confirmed booking', () => {
  assert.equal(venueLostAt([lostRow(before(30 * D)), lostRow(before(10 * D)), { status: 'CANCELLED', confirmedAt: null, cancelledAt: before(2 * D) }])!.getTime(), before(10 * D).getTime())
  assert.equal(venueLostAt([]), null)
  assert.equal(AUTO_CANCEL_REASON, 'No venue was confirmed in time.')
})

// No reminder column: a reminder counts as sent when the PREVIOUS cron run
// (now - 15 min) was already inside its window and after the venue was lost.
test('reminders sent before: the previous run decides, once per reminder', () => {
  const at = before(7 * D)
  const lostAt = before(30 * D)
  const runAt = (left: number) => new Date(at.getTime() - left)
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: runAt(3 * D) }), [])
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: runAt(3 * D - CRON_INTERVAL_MS + 1) }), [])
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: runAt(3 * D - CRON_INTERVAL_MS) }), [3])
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: runAt(1 * D) }), [3])
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: runAt(1 * D - CRON_INTERVAL_MS) }), [3, 1])
})

test('venue lost inside the 3-day window: the first run after the loss still reminds', () => {
  const at = before(7 * D)
  const lostAt = new Date(at.getTime() - 2 * D)
  const firstRun = new Date(lostAt.getTime() + 5 * 60 * 1000)
  assert.deepEqual(remindersSentBefore({ at, lostAt, now: firstRun }), [])
  const d = venueLostAutoCancelDecision({ eventStatus: 'PUBLISHED', eventStart: START, venueBookings: [lostRow(lostAt)], now: firstRun, remindersSent: remindersSentBefore({ at, lostAt, now: firstRun }) })
  assert.equal(d.action, 'remind')
})

test('reminder push names the deadline and the full refund', () => {
  const m = autoCancelReminderPush({ eventId: 'e1', eventTitle: 'Open Mic', daysLeft: 1, atLabel: '23 Jan 2027' })
  assert.equal(m.body, 'No venue is confirmed for Open Mic. If none is confirmed in 1 day (by 23 Jan 2027), the event will be cancelled automatically and every ticket refunded in full.')
  assert.match(autoCancelReminderPush({ eventId: 'e1', eventTitle: 'X', daysLeft: 3, atLabel: 'd' }).body, /in 3 days/)
  assert.equal(m.url, '/dashboard/organiser/events/e1')
})

console.log(`\n${passed} passed.`)
