// Batch 4 C item 2 (25 Dec 2026) - once someone has booked (a CONFIRMED or
// unexpired PENDING ticket, or an active lineup slot), the event's start
// can't move earlier than its CURRENT start. 409 EARLIER_START_BLOCKED,
// checked in api/events/[id] PATCH before any write.
// Fails on origin/qa: earlierStartGate / eventHasBookings do not exist.
//   npx tsx scripts/earlier-start.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { holdingBookingWhere } from '../src/lib/event-occupancy'
import { eventStartInstant } from '../src/lib/refund-policy'
import { EARLIER_START_BLOCKED, EARLIER_START_MESSAGE, earlierStartGate } from '../src/lib/venue-change-refund'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const D = '2027-01-30T00:00:00.000Z'
const cur = eventStartInstant(D, '19:00')

test('booked: one minute earlier is refused with the code and the form text', () => {
  const r = earlierStartGate({ currentStart: cur, nextStart: eventStartInstant(D, '18:59'), booked: true })
  assert.deepEqual(r, { error: EARLIER_START_MESSAGE, code: EARLIER_START_BLOCKED })
  assert.equal(EARLIER_START_MESSAGE, "People have already booked, so the show can't start earlier.")
})

test('booked: an earlier DATE at a later time is still earlier', () => {
  assert.ok(earlierStartGate({ currentStart: cur, nextStart: eventStartInstant('2027-01-29T00:00:00.000Z', '23:00'), booked: true }))
})

test('booked: the same start re-sent, or a later one, is fine', () => {
  assert.equal(earlierStartGate({ currentStart: cur, nextStart: eventStartInstant(D, '19:00'), booked: true }), null)
  assert.equal(earlierStartGate({ currentStart: cur, nextStart: eventStartInstant(D, '19:01'), booked: true }), null)
  assert.equal(earlierStartGate({ currentStart: cur, nextStart: eventStartInstant('2027-01-31T00:00:00.000Z', '10:00'), booked: true }), null)
})

test('nobody booked: an earlier start is allowed', () => {
  assert.equal(earlierStartGate({ currentStart: cur, nextStart: eventStartInstant(D, '17:00'), booked: false }), null)
})

test('past midnight India time: 00:30 on the 31st is later than 23:30 on the 30th', () => {
  const late = eventStartInstant(D, '23:30')
  assert.equal(earlierStartGate({ currentStart: late, nextStart: eventStartInstant('2027-01-31T00:00:00.000Z', '00:30'), booked: true }), null)
  assert.ok(earlierStartGate({ currentStart: eventStartInstant('2027-01-31T00:00:00.000Z', '00:30'), nextStart: late, booked: true }))
})

test('bookings count: CONFIRMED (seats held), unexpired PENDING and lineup slots not cancelled', () => {
  const now = new Date('2027-01-20T10:00:00Z')
  assert.deepEqual(holdingBookingWhere(now), { OR: [{ status: 'CONFIRMED', doorReleasedAt: null }, { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] })
  const src = read('src/lib/schedule-change.server.ts')
  const fn = src.slice(src.indexOf('export async function eventHasBookings'))
  assert.match(fn, /prisma\.booking\.count\(\{ where: \{ eventId, \.\.\.holdingBookingWhere\(now\) \} \}\)/)
  assert.match(fn, /prisma\.performance\.count\(\{ where: \{ eventId, cancelledAt: null \} \}\)/)
})

test('PATCH wiring: the gate runs before any write (nothing written on 409), end time not checked', () => {
  const src = read('src/app/api/events/[id]/route.ts')
  const patch = src.slice(src.indexOf('export async function PATCH'))
  const gate = patch.indexOf('earlierStartGate(')
  assert.ok(gate > 0, 'gate called in PATCH')
  const block = patch.slice(patch.lastIndexOf('if (date || startTime)', gate), patch.indexOf('status: 409', gate))
  assert.ok(!/endTime/.test(block), 'end time stays free')
  for (const w of ['prisma.$transaction(', '.update(', '.updateMany(', '.create(', '.delete(']) {
    const at = patch.indexOf(w)
    assert.ok(at === -1 || at > gate, `${w} comes after the gate`)
  }
})

test('edit form: the 409 shows the reason, in all 12 dictionaries', () => {
  const page = read('src/app/dashboard/organiser/events/[id]/edit/page.tsx')
  assert.match(page, /data\?\.code === 'EARLIER_START_BLOCKED'\) throw new Error\(ed\.earlierStartBlocked\)/)
  for (const l of ['en', 'hi', 'mr', 'bn', 'de', 'es', 'fr', 'gu', 'kn', 'ml', 'ta', 'te']) {
    assert.match(read(`src/lib/i18n/dictionaries/${l}.ts`), /earlierStartBlocked: "/, l)
  }
  assert.match(read('src/lib/i18n/dictionaries/en.ts'), /earlierStartBlocked: "People have already booked, so the show can't start earlier\."/)
})

console.log(`\n${passed} passed.`)
