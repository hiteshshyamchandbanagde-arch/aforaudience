// FIX-1 (24 Dec 2026) - a show's start and end are read in India time,
// whatever the machine's time zone. Before, eventStartInstant and its
// copies used setHours(): under TZ=UTC (Vercel) a 30 Jan 18:00 show became
// 18:00Z = "30 Jan, 11:30 PM" and every refund cutoff ran 5.5 h late.
//
// The file re-runs itself under TZ=UTC, Asia/Kolkata and America/New_York;
// every run must pass with the same expectations. Run with tsx:
//
//   npx tsx scripts/event-time-zone.test.ts
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { computeRefund, eventStartInstant } from '../src/lib/refund-policy'
import { eventStartsAt } from '../src/lib/application-status'
import { getEventEndDateTime } from '../src/lib/eventTime'
import { eventEndAt, eventStartAt } from '../src/lib/pay-at-entry'
import { liveCityNames } from '../src/lib/live-cities'
import { holderRefundOffer, scheduleChangePush, scheduleLabel } from '../src/lib/venue-change-refund'

const ZONES = ['UTC', 'Asia/Kolkata', 'America/New_York']

if (!process.env.EVENT_TZ_CHILD) {
  let failed = 0
  for (const tz of ZONES) {
    console.log(`== TZ=${tz}`)
    const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1]], {
      env: { ...process.env, TZ: tz, EVENT_TZ_CHILD: '1' },
      stdio: 'inherit',
    })
    if (r.status !== 0) failed++
  }
  if (failed) {
    console.error(`${failed} of ${ZONES.length} time zones failed`)
    process.exit(1)
  }
  console.log(`all ${ZONES.length} time zones passed`)
} else {
  let passed = 0
  let failures = 0
  const test = (name: string, fn: () => void) => {
    try {
      fn()
      passed++
      console.log(`ok - ${name}`)
    } catch (e) {
      failures++
      console.log(`not ok - ${name}\n  ${(e as Error).message.split('\n').join('\n  ')}`)
    }
  }

  const HOUR = 60 * 60 * 1000
  const DAY = 24 * HOUR
  // The form stores Event.date as UTC midnight of the chosen day.
  const JAN30 = new Date('2027-01-30T00:00:00.000Z')
  // Older seeded rows carry a time of day; both must read as 30 Jan in India.
  const JAN30_SEEDED = new Date('2027-01-30T01:45:02.841Z')
  const JAN30_AFTERNOON = new Date('2027-01-30T13:00:00.000Z')

  test('[FIX-1] 18:00 on 30 Jan is 12:30Z (6:00 PM India) and reads "30 Jan, 6:00 PM"', () => {
    const start = eventStartInstant(JAN30, '18:00')
    assert.equal(start.toISOString(), '2027-01-30T12:30:00.000Z')
    assert.equal(scheduleLabel(start), '30 Jan, 6:00 PM')
  })

  test('[FIX-1] every stored shape of Event.date gives the same India day', () => {
    for (const d of [JAN30, JAN30_SEEDED, JAN30_AFTERNOON, '2027-01-30', JAN30.toISOString()]) {
      assert.equal(eventStartInstant(d, '18:00').toISOString(), '2027-01-30T12:30:00.000Z', String(d))
    }
  })

  test('[FIX-1] 00:30 and 23:45 shows stay on their India day', () => {
    assert.equal(eventStartInstant(JAN30, '00:30').toISOString(), '2027-01-29T19:00:00.000Z')
    assert.equal(scheduleLabel(eventStartInstant(JAN30, '00:30')), '30 Jan, 12:30 AM')
    assert.equal(eventStartInstant(JAN30, '23:45').toISOString(), '2027-01-30T18:15:00.000Z')
    assert.equal(scheduleLabel(eventStartInstant(JAN30, '23:45')), '30 Jan, 11:45 PM')
  })

  test('[FIX-1] eventStartsAt (applications) and pay-at-entry eventStartAt agree with eventStartInstant', () => {
    const want = '2027-01-30T12:30:00.000Z'
    assert.equal(eventStartsAt({ date: JAN30, startTime: '18:00' }).toISOString(), want)
    assert.equal(eventStartAt({ date: JAN30, startTime: '18:00' }).toISOString(), want)
  })

  test('[FIX-1] end past midnight: 21:00-02:00 ends 31 Jan 02:00 India', () => {
    const ev = { date: JAN30, startTime: '21:00', endTime: '02:00' }
    assert.equal(getEventEndDateTime(ev).toISOString(), '2027-01-30T20:30:00.000Z')
    assert.equal(eventEndAt(ev).toISOString(), '2027-01-30T20:30:00.000Z')
  })

  test('[FIX-1] same-day end: 18:00-21:30 ends 30 Jan 21:30 India', () => {
    const ev = { date: JAN30, startTime: '18:00', endTime: '21:30' }
    assert.equal(getEventEndDateTime(ev).toISOString(), '2027-01-30T16:00:00.000Z')
    assert.equal(eventEndAt(ev).toISOString(), '2027-01-30T16:00:00.000Z')
  })

  const PAID = { totalAmount: 1020, bookingFeeAmount: 20 }
  const start = () => eventStartInstant(JAN30, '18:00')
  // 30 Jan 6:00 PM India, written out: the boundaries are fixed instants.
  const S = new Date('2027-01-30T12:30:00.000Z').getTime()

  // One 7-day rule (24 Dec 2026): the 14-day / 50% tiers are gone. The
  // boundary is the India calendar day (show day minus 7), not the clock.
  test('[refund-7] 8 days before 6:00 PM India -> full', () => {
    const s = S
    assert.equal(computeRefund(PAID, start(), new Date(s - 8 * DAY)).tier, 'full')
  })

  test('[refund-7] 7-day boundary is the India day, whatever the clock', () => {
    const s = S
    const H = 60 * 60 * 1000
    assert.equal(computeRefund(PAID, start(), new Date(s - 7 * DAY)).tier, 'full')
    assert.equal(computeRefund(PAID, start(), new Date(s - 7 * DAY + 1000)).tier, 'full')
    // 23:59 India on day -7 still full; 00:00 India on day -6 none.
    assert.equal(computeRefund(PAID, start(), new Date(s - 7 * DAY + 6 * H - 60_000)).tier, 'full')
    assert.equal(computeRefund(PAID, start(), new Date(s - 7 * DAY + 6 * H)).tier, 'under7')
  })

  test('[FIX-1] "show has started" at 6:00 PM India', () => {
    const s = S
    assert.equal(computeRefund(PAID, start(), new Date(s - 1000)).tier, 'under7')
    assert.equal(computeRefund(PAID, start(), new Date(s)).tier, 'past')
  })

  // A holder agreed to 30 Jan 18:00; the show moved to 31 Jan 18:00 well
  // ahead of time (updatedAt long ago): the offer closes 24 h before the new
  // start, i.e. 30 Jan 6:00 PM India.
  const movedBooking = { status: 'CONFIRMED', createdAt: '2026-12-01T00:00:00.000Z', agreedStartAt: '2027-01-30T12:30:00.000Z', agreedCity: 'Mumbai' }
  const movedEvent = { date: new Date('2027-01-31T00:00:00.000Z'), startTime: '18:00', updatedAt: '2027-01-02T00:00:00.000Z', venue: { city: 'Mumbai' } }

  test('[FIX-1] 24 h boundary: the schedule offer closes 24 h before 6:00 PM India', () => {
    const newStart = new Date('2027-01-31T12:30:00.000Z').getTime()
    const before = holderRefundOffer({ booking: movedBooking, event: movedEvent, venueBookings: null, now: new Date(newStart - DAY - 1000) })
    assert.equal(before.open, true)
    assert.equal(before.open && before.kind === 'schedule_changed' && before.until.toISOString(), '2027-01-30T12:30:00.000Z')
    const at = holderRefundOffer({ booking: movedBooking, event: movedEvent, venueBookings: null, now: new Date(newStart - DAY) })
    assert.equal(at.open, false)
  })

  test('[FIX-1] push text of a changed show reads India times', () => {
    const from = eventStartInstant(JAN30, '18:00')
    const to = eventStartInstant(movedEvent.date, '20:30')
    const until = new Date(to.getTime() - DAY)
    assert.equal(
      scheduleChangePush({ eventTitle: 'Open Mic', from, to, until }).body,
      'Open Mic moved from 30 Jan, 6:00 PM to 31 Jan, 8:30 PM. Keep your ticket or get a full refund by 30 Jan, 8:30 PM.',
    )
  })

  test('[FIX-1] live cities: a show counts as upcoming until 6:00 PM India', () => {
    const events = [{ date: JAN30, startTime: '18:00', venue: { city: 'Pune' } }]
    const s = S
    assert.deepEqual(liveCityNames(events, new Date(s - 1000)), ['Pune'])
    assert.deepEqual(liveCityNames(events, new Date(s)), [])
  })

  console.log(`${passed} passed, ${failures} failed (TZ=${process.env.TZ})`)
  if (failures) process.exit(1)
}
