// Batch 3 item 2 (23 Dec 2026) - boundary self-tests for src/lib/door-release.ts
// (pay at the door: unpaid seats released 30 minutes before the start).
// Fails on origin/qa: the rule file does not exist there.
//   npx tsx scripts/door-release.test.ts
import assert from 'node:assert/strict'
import {
  doorReleaseAt,
  isDoorReleaseCandidate,
  isDoorReleaseDue,
  isDoorReleased,
  bookedLate,
  istClock,
  istClock24,
  doorReleaseNote,
  releasedDoorMessage,
  canReadmitReleased,
  canExtendDoorRelease,
  extraMinutes,
  inDoorReminderWindow,
  ticketDoorRelease,
  ticketDoorReleaseNote,
} from '../src/lib/door-release'
import { readFileSync } from 'node:fs'
import { attendancePeople } from '../src/lib/checkin-counts'
import { effectiveAttendance } from '../src/lib/pay-at-entry'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const MIN = 60_000
const SEC = 1000
// Show on 24 Dec 2026 at 19:00 India time = 13:30 UTC; release at 18:30 IST = 13:00 UTC.
const ev = { date: '2026-12-24T00:00:00.000Z', startTime: '19:00', doorReleaseExtraMin: 0 }
const start = new Date('2026-12-24T19:00:00+05:30')
const early = new Date('2026-12-20T10:00:00Z')
const due = (over: Record<string, unknown> = {}) => ({
  status: 'CONFIRMED',
  paymentMethod: 'AT_ENTRY',
  totalAmount: 500,
  entryPaidAt: null,
  checkedInAt: null,
  doorReleasedAt: null,
  createdAt: early,
  ...over,
})
const before = (ms: number) => new Date(start.getTime() - ms)

test('release time is 30 min before the start (18:30 IST for a 19:00 show)', () => {
  assert.equal(doorReleaseAt(ev, early).toISOString(), '2026-12-24T13:00:00.000Z')
  assert.equal(doorReleaseAt(ev).toISOString(), '2026-12-24T13:00:00.000Z')
})

test('30:01 before the start: not released; 30:00: released; 29:59: released', () => {
  assert.equal(isDoorReleaseDue(due(), ev, before(30 * MIN + SEC)), false)
  assert.equal(isDoorReleaseDue(due(), ev, before(30 * MIN)), true)
  assert.equal(isDoorReleaseDue(due(), ev, before(30 * MIN - SEC)), true)
})

test('machine time zone does not matter (UTC, IST, New York)', () => {
  const saved = process.env.TZ
  const out: string[] = []
  for (const tz of ['UTC', 'Asia/Kolkata', 'America/New_York']) {
    process.env.TZ = tz
    out.push(doorReleaseAt(ev, early).toISOString())
    assert.equal(isDoorReleaseDue(due(), ev, before(30 * MIN + SEC)), false, tz)
    assert.equal(isDoorReleaseDue(due(), ev, before(30 * MIN)), true, tz)
    assert.equal(istClock(doorReleaseAt(ev, early)), '6:30 pm', tz)
    // A Date-object event date (as Prisma returns it) gives the same instant.
    assert.equal(doorReleaseAt({ ...ev, date: new Date('2026-12-24T00:00:00.000Z') }, early).toISOString(), '2026-12-24T13:00:00.000Z', tz)
  }
  process.env.TZ = saved
  assert.deepEqual(new Set(out).size, 1)
})

test('show just after midnight: release lands on the previous India day', () => {
  const night = { date: '2026-12-25T00:00:00.000Z', startTime: '00:15' }
  const at = doorReleaseAt(night, early)
  assert.equal(at.toISOString(), new Date('2026-12-24T23:45:00+05:30').toISOString())
  assert.equal(istClock(at), '11:45 pm')
  assert.equal(istClock24(at), '23:45')
})

test('extra 15 min moves the release to 18:45 (and only 0/15 counts)', () => {
  const ext = { ...ev, doorReleaseExtraMin: 15 }
  assert.equal(doorReleaseAt(ext, early).toISOString(), '2026-12-24T13:15:00.000Z')
  assert.equal(isDoorReleaseDue(due(), ext, before(15 * MIN + SEC)), false)
  assert.equal(isDoorReleaseDue(due(), ext, before(15 * MIN)), true)
  assert.equal(extraMinutes({ doorReleaseExtraMin: 7 }), 0)
  assert.equal(extraMinutes({ doorReleaseExtraMin: null }), 0)
})

test('booked less than 30 min before the start: released only at the start', () => {
  const late = before(29 * MIN)
  assert.equal(bookedLate(ev, late), true)
  assert.equal(doorReleaseAt(ev, late).getTime(), start.getTime())
  assert.equal(isDoorReleaseDue(due({ createdAt: late }), ev, before(SEC)), false)
  assert.equal(isDoorReleaseDue(due({ createdAt: late }), ev, start), true)
  // exactly 30:00 before is not "less than 30 minutes"
  assert.equal(bookedLate(ev, before(30 * MIN)), false)
  // late + extra 15: start + 15
  assert.equal(doorReleaseAt({ ...ev, doorReleaseExtraMin: 15 }, late).getTime(), start.getTime() + 15 * MIN)
  assert.match(doorReleaseNote(ev, late), /less than 30 minutes before the start/)
  assert.match(doorReleaseNote(ev, late), /7:00 pm/)
})

test('who is never released: free, online, UPI, paid at the door, checked in, a guest in, not confirmed', () => {
  const now = start
  assert.equal(isDoorReleaseDue(due({ totalAmount: 0 }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ totalAmount: null }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ paymentMethod: 'ONLINE' }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ paymentMethod: 'DIRECT' }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ paymentMethod: 'NONE' }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ entryPaidAt: before(40 * MIN) }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ checkedInAt: before(40 * MIN) }), ev, now), false)
  assert.equal(isDoorReleaseDue(due(), ev, now, 1), false, 'one guest scanned and paid keeps the whole booking')
  assert.equal(isDoorReleaseDue(due({ status: 'PENDING' }), ev, now), false)
  assert.equal(isDoorReleaseDue(due({ status: 'CANCELLED' }), ev, now), false)
  assert.equal(isDoorReleaseCandidate(due({ totalAmount: '250' })), true)
})

test('written-down release stays released; due-but-not-written counts as released on read', () => {
  assert.equal(isDoorReleaseDue(due({ doorReleasedAt: before(30 * MIN) }), ev, start), false, 'already written: not due again')
  assert.equal(isDoorReleased(due({ doorReleasedAt: before(30 * MIN) }), ev, before(60 * MIN)), true)
  assert.equal(isDoorReleased(due(), ev, before(30 * MIN)), true)
  assert.equal(isDoorReleased(due(), ev, before(31 * MIN)), false)
  // a late arrival let in after paying is no longer released
  assert.equal(isDoorReleased(due({ doorReleasedAt: before(30 * MIN), entryPaidAt: start, checkedInAt: start }), ev, start), false)
})

test('texts: ticket line in India time, door staff message', () => {
  assert.equal(doorReleaseNote(ev, early), 'Reach the door and pay by 6:30 pm. After that your seats are released.')
  assert.equal(doorReleaseNote({ ...ev, startTime: '12:15' }, early), 'Reach the door and pay by 11:45 am. After that your seats are released.')
  assert.equal(doorReleaseNote({ ...ev, startTime: '12:45' }, early), 'Reach the door and pay by 12:15 pm. After that your seats are released.')
  assert.equal(releasedDoorMessage(doorReleaseAt(ev, early), 4), 'Released at 18:30. Seats left: 4')
  assert.equal(releasedDoorMessage(doorReleaseAt(ev, early), -2), 'Released at 18:30. Seats left: 0')
})

test('late arrival: let in only when enough seats are left', () => {
  assert.equal(canReadmitReleased(2, 2), true)
  assert.equal(canReadmitReleased(2, 1), false)
  assert.equal(canReadmitReleased(1, 0), false)
  assert.equal(canReadmitReleased(0, 5), false)
})

test('"Wait 15 more minutes": once, and only before the release time', () => {
  assert.equal(canExtendDoorRelease(ev, before(40 * MIN)), true)
  assert.equal(canExtendDoorRelease(ev, before(30 * MIN + SEC)), true)
  assert.equal(canExtendDoorRelease(ev, before(30 * MIN)), false)
  assert.equal(canExtendDoorRelease(ev, start), false)
  assert.equal(canExtendDoorRelease({ ...ev, doorReleaseExtraMin: 15 }, before(40 * MIN)), false)
})

test('day-of-show reminder: one 15-min window, 2 h before the release', () => {
  const at = doorReleaseAt(ev, early) // 18:30 IST
  assert.equal(inDoorReminderWindow(at, new Date(at.getTime() - 2 * 60 * MIN - SEC)), false)
  assert.equal(inDoorReminderWindow(at, new Date(at.getTime() - 2 * 60 * MIN)), true)
  assert.equal(inDoorReminderWindow(at, new Date(at.getTime() - 105 * MIN - SEC)), true)
  assert.equal(inDoorReminderWindow(at, new Date(at.getTime() - 105 * MIN)), false)
})

test('ticket line and My Tickets data only for unpaid pay-at-door bookings', () => {
  assert.equal(ticketDoorReleaseNote(due(), ev), 'Reach the door and pay by 6:30 pm. After that your seats are released.')
  assert.equal(ticketDoorReleaseNote(due({ totalAmount: 0 }), ev), null)
  assert.equal(ticketDoorReleaseNote(due({ paymentMethod: 'ONLINE' }), ev), null)
  assert.equal(ticketDoorReleaseNote(due({ entryPaidAt: early }), ev), null)
  assert.equal(ticketDoorReleaseNote(due({ doorReleasedAt: early }), ev), null)
  assert.deepEqual(ticketDoorRelease(due(), ev), { at: '2026-12-24T13:00:00.000Z', late: false })
  assert.deepEqual(ticketDoorRelease(due({ createdAt: before(10 * MIN) }), ev), { at: start.toISOString(), late: true })
  assert.equal(ticketDoorRelease(due(), ev, true), null, 'used at the door')
})

// Batch 4 A2 item 3 - the door list says "Released", not "No-show", for a
// released unpaid door seat; counts in people, nobody twice.
test('door list: a released booking counts as Released, not No-show, before and after the start', () => {
  for (const now of [before(30 * MIN), start, new Date(start.getTime() + 60 * MIN)]) {
    const b = due()
    assert.equal(effectiveAttendance({ ...b, attendance: 'RESERVED' }, ev, now), 'NO_SHOW', 'stored/effective data stays NO_SHOW')
    const released = isDoorReleased(b, ev, now)
    assert.equal(released, true)
    assert.deepEqual(
      attendancePeople([
        { seats: { General: 3 }, checkedInAt: null, attendance: 'NO_SHOW', released },
        { seats: { General: 1 }, checkedInAt: null, attendance: 'NO_SHOW', released: false },
        { seats: { General: 2 }, checkedInAt: null, attendance: 'RESERVED', released: false },
      ]),
      { reserved: 2, attended: 0, noShow: 1, released: 3 },
    )
  }
  // A written-down release (cron ran) reads the same.
  assert.equal(isDoorReleased(due({ doorReleasedAt: before(30 * MIN) }), ev, start), true)
  // One minute before the release time: still reserved, not released.
  assert.equal(isDoorReleased(due(), ev, before(31 * MIN)), false)
})

test('door list: a guest checked in means not released; attended wins over a stale flag', () => {
  assert.equal(isDoorReleased(due(), ev, start, 1), false)
  assert.deepEqual(
    attendancePeople([{ seats: { General: 2 }, checkedInAt: start, attendance: 'ATTENDED', released: true }]),
    { reserved: 0, attended: 2, noShow: 0, released: 0 },
  )
})

test('attendees API sends released (isDoorReleased with checked-in guests) and the page shows it', () => {
  const route = readFileSync(new URL('../src/app/api/events/[id]/attendees/route.ts', import.meta.url), 'utf8')
  assert.match(route, /released: isDoorReleased\(b, event, now, b\.companionTags\.filter\(\(t\) => !!t\.checkedInAt\)\.length\)/)
  const page = readFileSync(new URL('../src/app/dashboard/organiser/events/[id]/checkin/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /a\.released \? tr\.payAtEntry\.released/)
  assert.match(page, /tr\.payAtEntry\.released\} \{attendanceMeta\.released\}/)
})

console.log(`\n${passed} passed`)
