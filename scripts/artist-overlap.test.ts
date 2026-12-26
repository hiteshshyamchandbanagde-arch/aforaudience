// Batch 4 part B item 1 (25 Dec 2026) - self-tests for src/lib/artist-overlap.ts:
// which of an artist's shows block a new one (touching, 1 minute overlap,
// past midnight, three shows, cancelled / draft / completed), the two-times
// check, the 24 h limit, expiry read, the gate (all need a yes, a moved show
// voids a yes), am/pm text in India time on a UTC and a New York machine.
// Fails on origin/qa: the module does not exist.
//   npx tsx scripts/artist-overlap.test.ts
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  approvalStillCounts,
  approveBlockedReason,
  blockingPerformances,
  canAskAgain,
  checkOverlapTimes,
  effectiveOverlapStatus,
  eveningOrder,
  formatAmPm,
  hhmmAmPm,
  overlapAskPush,
  overlapExpiresAt,
  overlapGate,
  overlapTimelineLines,
  overlapArea,
  parseOverlapTimes,
  resolveOverlapTimes,
  showWindow,
  timeInShow,
} from '../src/lib/artist-overlap'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const D = '2027-01-30T00:00:00.000Z'
const ev = (id: string, startTime: string, endTime: string, status = 'APPROVED', date = D) => ({ id, date, startTime, endTime, status })
const perf = (id: string, e: ReturnType<typeof ev>, cancelledAt: Date | null = null) => ({ id, cancelledAt, event: e })
// 30 Jan 2027 HH:MM India time as epoch ms
const ist = (hhmm: string, dayOffset = 0) => {
  const [h, m] = hhmm.split(':').map(Number)
  return Date.UTC(2027, 0, 30 + dayOffset, h, m) - 330 * 60_000
}

test('touching shows (6-8 pm and 8-10 pm) do not block', () => {
  assert.equal(blockingPerformances(ev('new', '20:00', '22:00'), [perf('p', ev('a', '18:00', '20:00'))]).length, 0)
  assert.equal(blockingPerformances(ev('new', '16:00', '18:00'), [perf('p', ev('a', '18:00', '20:00'))]).length, 0)
})

test('a 1 minute overlap blocks', () => {
  assert.deepEqual(blockingPerformances(ev('new', '19:59', '22:00'), [perf('p', ev('a', '18:00', '20:00'))]).map((p) => p.id), ['p'])
})

test('past midnight: 10 pm-1:30 am blocks a show at 1 am the next day, not one at 1:30 am', () => {
  const late = perf('p', ev('a', '22:00', '01:30'))
  const next = '2027-01-31T00:00:00.000Z'
  assert.equal(blockingPerformances(ev('n1', '01:00', '03:00', 'APPROVED', next), [late]).length, 1)
  assert.equal(blockingPerformances(ev('n2', '01:30', '03:00', 'APPROVED', next), [late]).length, 0)
})

test('three shows: two overlapping ones both block, the one apart does not', () => {
  const ps = [perf('p1', ev('a', '18:00', '20:00')), perf('p2', ev('b', '21:00', '23:00')), perf('p3', ev('c', '14:00', '16:00'))]
  assert.deepEqual(blockingPerformances(ev('new', '19:00', '22:00'), ps).map((p) => p.id), ['p1', 'p2'])
})

test('cancelled performance, and CANCELLED / COMPLETED / DRAFT events, never block; PENDING_APPROVAL does', () => {
  const nw = ev('new', '19:00', '21:00')
  assert.equal(blockingPerformances(nw, [perf('p', ev('a', '18:00', '20:00'), new Date())]).length, 0)
  for (const s of ['CANCELLED', 'COMPLETED', 'DRAFT']) assert.equal(blockingPerformances(nw, [perf('p', ev('a', '18:00', '20:00', s))]).length, 0, s)
  assert.equal(blockingPerformances(nw, [perf('p', ev('a', '18:00', '20:00', 'PENDING_APPROVAL'))]).length, 1)
  // the same event never blocks itself
  assert.equal(blockingPerformances(nw, [perf('p', nw)]).length, 0)
})

test('evening order: by start, whichever was booked first', () => {
  const a = ev('a', '19:00', '21:00')
  const b = ev('b', '18:00', '20:00')
  assert.equal(eveningOrder(a, b).earlier.id, 'b')
  assert.equal(eveningOrder(a, b).bookedIsEarlier, false)
  assert.equal(eveningOrder(b, a).bookedIsEarlier, true)
})

test('times: leave inside the earlier show, arrive inside the later, not before leaving', () => {
  const booked = ev('a', '18:00', '20:00')
  const fresh = ev('b', '19:00', '21:00')
  assert.equal(checkOverlapTimes(booked, fresh, ist('19:45'), ist('20:15')), null)
  assert.equal(checkOverlapTimes(booked, fresh, ist('20:30'), ist('20:45')), 'LEAVE_OUTSIDE_EARLIER')
  assert.equal(checkOverlapTimes(booked, fresh, ist('19:00'), ist('21:30')), 'ARRIVE_OUTSIDE_LATER')
  assert.equal(checkOverlapTimes(booked, fresh, ist('19:50'), ist('19:30')), 'ARRIVE_BEFORE_LEAVE')
  assert.equal(checkOverlapTimes(booked, fresh, 'x', ist('19:30')), 'INVALID_TIME')
  // order of the evening, not booking order: the booked show is the later one
  assert.equal(checkOverlapTimes(fresh, booked, ist('19:45'), ist('20:15')), null)
})

test('timeInShow puts an HH:MM inside the show, past midnight on the next day', () => {
  assert.equal(timeInShow(ev('a', '18:00', '20:00'), '19:45'), ist('19:45'))
  assert.equal(timeInShow(ev('a', '22:00', '01:30'), '00:30'), ist('00:30', 1))
  assert.equal(timeInShow(ev('a', '22:00', '01:30'), '25:00'), null)
})

test('expiresAt: 24 h after asking, or the earlier show\'s start if sooner', () => {
  const booked = ev('a', '18:00', '20:00')
  const fresh = ev('b', '19:00', '21:00')
  const askedEarly = new Date(ist('18:00', -3))
  assert.equal(overlapExpiresAt(askedEarly, booked, fresh).getTime(), askedEarly.getTime() + 24 * 3600_000)
  const askedLate = new Date(ist('10:00'))
  assert.equal(overlapExpiresAt(askedLate, booked, fresh).getTime(), ist('18:00'))
})

test('reads treat a PENDING row past expiresAt as EXPIRED', () => {
  const now = new Date(ist('12:00'))
  assert.equal(effectiveOverlapStatus({ status: 'PENDING', expiresAt: new Date(ist('11:59')) }, now), 'EXPIRED')
  assert.equal(effectiveOverlapStatus({ status: 'PENDING', expiresAt: new Date(ist('12:01')) }, now), 'PENDING')
  assert.equal(effectiveOverlapStatus({ status: 'APPROVED', expiresAt: new Date(ist('11:00')) }, now), 'APPROVED')
})

test('gate: every blocking show needs a yes; pending, declined, expired and missing do not count', () => {
  const fresh = ev('new', '19:00', '22:00')
  const p1 = perf('p1', ev('a', '18:00', '20:00'))
  const p2 = perf('p2', ev('b', '21:00', '23:00'))
  const now = new Date(ist('10:00'))
  const exp = new Date(ist('18:00'))
  const yes1 = { blockingPerformanceId: 'p1', status: 'APPROVED', expiresAt: exp, leaveAt: ist('19:45'), arriveAt: ist('20:00') }
  const yes2 = { blockingPerformanceId: 'p2', status: 'APPROVED', expiresAt: exp, leaveAt: ist('21:30'), arriveAt: ist('21:45') }
  assert.deepEqual(overlapGate(fresh, [], [], now), { ok: true })
  assert.deepEqual(overlapGate(fresh, [p1, p2], [yes1], now), { ok: false, code: 'ARTIST_OVERLAP', missing: ['p2'] })
  assert.deepEqual(overlapGate(fresh, [p1, p2], [yes1, yes2], now), { ok: true })
  for (const status of ['PENDING', 'DECLINED', 'WITHDRAWN']) {
    assert.equal(overlapGate(fresh, [p1], [{ ...yes1, status }], now).ok, false, status)
  }
  assert.equal(overlapGate(fresh, [p1], [{ ...yes1, status: 'PENDING' }], new Date(ist('18:30'))).ok, false)
  // the newest request decides
  const older = { ...yes1, createdAt: new Date(ist('09:00')) }
  const newer = { ...yes1, status: 'PENDING', createdAt: new Date(ist('09:30')) }
  assert.equal(overlapGate(fresh, [p1], [newer, older], now).ok, false)
})

test('a yes stops counting when a show moves so the times no longer fit', () => {
  const fresh = ev('new', '19:00', '22:00')
  const r = { blockingPerformanceId: 'p1', status: 'APPROVED', expiresAt: new Date(ist('18:00')), leaveAt: ist('19:45'), arriveAt: ist('20:00') }
  const now = new Date(ist('10:00'))
  assert.equal(approvalStillCounts(r, ev('a', '18:00', '20:00'), fresh, now), true)
  assert.equal(approvalStillCounts(r, ev('a', '17:00', '19:30'), fresh, now), false)
})

test('ask again after a no only with different times', () => {
  const now = new Date(ist('10:00'))
  const prev = { status: 'DECLINED', expiresAt: new Date(ist('18:00')), leaveAt: new Date(ist('19:45')), arriveAt: new Date(ist('20:15')) }
  assert.equal(canAskAgain(prev, new Date(ist('19:45')), new Date(ist('20:15')), now), false)
  assert.equal(canAskAgain(prev, new Date(ist('19:40')), new Date(ist('20:15')), now), true)
  assert.equal(canAskAgain({ ...prev, status: 'PENDING', expiresAt: new Date(ist('09:00')) }, new Date(ist('19:45')), new Date(ist('20:15')), now), false)
  assert.equal(canAskAgain(null, ist('19:45'), ist('20:15'), now), true)
})

test('am/pm text in India time', () => {
  assert.equal(formatAmPm(ist('19:45')), '7:45 pm')
  assert.equal(formatAmPm(ist('00:05', 1)), '12:05 am')
  assert.equal(formatAmPm(ist('12:00')), '12:00 pm')
  assert.equal(hhmmAmPm('07:00'), '7:00 am')
  assert.equal(hhmmAmPm('19:30'), '7:30 pm')
})

test('shared timeline: own show named with "your show", the other only time and area', () => {
  const a = { ...ev('a', '18:00', '20:00'), title: 'Kothrud Comedy', area: 'Kothrud', mine: true }
  const b = { ...ev('b', '19:00', '21:00'), title: 'Baner Night', area: 'Baner', mine: false }
  const lines = overlapTimelineLines(b, a, ist('19:45'), ist('20:15'))
  assert.deepEqual(lines, [
    'Show 1 (Kothrud Comedy, your show): 6:00 pm to 8:00 pm, Kothrud.',
    'Leaves at 7:45 pm.',
    'Arrives at 8:15 pm.',
    'Show 2: 7:00 pm to 9:00 pm, Baner.',
  ])
  assert.ok(!lines.join(' ').includes('Baner Night'))
  assert.ok(!lines.join(' ').toLowerCase().includes('first show'))
})

test('push to the booked organiser holds the time that matters to them', () => {
  const booked = ev('a', '19:00', '21:00')
  const fresh = ev('b', '18:00', '20:00')
  assert.match(overlapAskPush('Asha', booked, fresh, ist('19:45'), ist('20:15'), ist('18:00'), new Date(ist('10:00'))).body, /^Asha arrives at your show at 8:15 pm \(starts 7:00 pm\)\. Answer by 6:00 pm today\.$/)
  const earlyBooked = ev('a', '18:00', '20:00')
  const laterFresh = ev('b', '19:00', '21:00')
  assert.match(overlapAskPush('Asha', earlyBooked, laterFresh, ist('19:45'), ist('20:15'), ist('18:00'), new Date(ist('10:00'))).body, /^Asha leaves your show at 7:45 pm \(ends 8:00 pm\)/)
})

test('Approve is disabled with a reason while waiting, declined or expired', () => {
  assert.equal(approveBlockedReason(null), null)
  assert.equal(approveBlockedReason('APPROVED'), null)
  assert.equal(approveBlockedReason('PENDING'), 'Waiting for the other organiser.')
  assert.ok(approveBlockedReason('DECLINED'))
  assert.ok(approveBlockedReason('EXPIRED'))
})

test('area: the address part before the city, else the city', () => {
  assert.equal(overlapArea({ address: '12 Lane 5, Kothrud, Pune 411038', city: 'Pune' }), 'Kothrud')
  assert.equal(overlapArea({ address: 'Shop 3, FC Road, Baner, Pune, Maharashtra', city: 'Pune', state: 'Maharashtra' }), 'Baner')
  assert.equal(overlapArea({ address: 'Somewhere', city: 'Pune' }), 'Pune')
  assert.equal(overlapArea(null), '')
})

test('HH:MM inputs resolve in evening order and are checked', () => {
  const booked = ev('a', '18:00', '20:00')
  const fresh = ev('b', '19:00', '21:00')
  assert.deepEqual(resolveOverlapTimes(booked, fresh, { leave: '19:45', arrive: '20:15' }), { leaveAt: new Date(ist('19:45')), arriveAt: new Date(ist('20:15')) })
  assert.deepEqual(resolveOverlapTimes(booked, fresh, { leave: '20:30', arrive: '20:45' }), { error: 'LEAVE_OUTSIDE_EARLIER' })
  assert.deepEqual(resolveOverlapTimes(booked, fresh, { leave: 'x', arrive: '20:45' }), { error: 'INVALID_TIME' })
  assert.deepEqual(parseOverlapTimes({ p1: { leave: '19:45', arrive: '20:15' }, p2: { leave: 1 }, p3: null }), { p1: { leave: '19:45', arrive: '20:15' } })
  assert.deepEqual(parseOverlapTimes('nope'), {})
})

test('same results on a UTC and a New York machine', () => {
  if (process.env.OVERLAP_TZ_CHILD) return
  for (const tz of ['UTC', 'America/New_York']) {
    const out = execFileSync(process.execPath, ['--import', 'tsx', new URL(import.meta.url).pathname], {
      env: { ...process.env, TZ: tz, OVERLAP_TZ_CHILD: '1' },
      encoding: 'utf8',
    })
    assert.match(out, /all \d+ passed/, tz)
  }
  assert.equal(showWindow(ev('a', '18:00', '20:00')).start, ist('18:00'))
})

console.log(`artist-overlap: all ${passed} passed`)
