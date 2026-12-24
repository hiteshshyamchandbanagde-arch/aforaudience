// Batch 2 (24 Dec 2026) - moving an event to a venue in another city opens
// the full refund offer, so POST /api/venue-bookings now warns the organiser
// (409 SCHEDULE_REFUND_CONFIRM, count + up to X) BEFORE any write and tells
// every holder and guest once after the change commits, like a date/time
// change in PATCH /api/events/[id]. Drafts: no warning, no push. Same city:
// unchanged. Run with tsx:
//
//   npx tsx scripts/venue-move-confirm.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as vcr from '../src/lib/venue-change-refund'

let passed = 0
let failures = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failures++
    console.log(`not ok - ${name}\n  ${(e as Error).message.split('\n').join('\n  ')}`)
  }
}

type Gate = (plan: { count: number; maxAmount: number } | null, confirmed: unknown, fmt: (n: number) => string) => { code: string; count: number; maxAmount: number; error: string } | null
const gate = (vcr as unknown as { scheduleRefundGate?: Gate }).scheduleRefundGate
type Pending = (ev: { status: string; venueId: string | null }, next: unknown) => boolean
const pending = (vcr as unknown as { venueMovePending?: Pending }).venueMovePending
const fmt = (n: number) => `Rs ${n}`

test('gate: holders with an offer and no confirm -> 409 body with count and maxAmount', () => {
  assert.equal(typeof gate, 'function', 'scheduleRefundGate is exported')
  const g = gate!({ count: 3, maxAmount: 1500 }, undefined, fmt)
  assert.ok(g)
  assert.equal(g!.code, 'SCHEDULE_REFUND_CONFIRM')
  assert.equal(g!.count, 3)
  assert.equal(g!.maxAmount, 1500)
  assert.match(g!.error, /3 bookings .*Rs 1500/)
})

test('gate: confirmScheduleRefund true goes on; "true" as a string does not', () => {
  assert.equal(gate!({ count: 1, maxAmount: 100 }, true, fmt), null)
  assert.ok(gate!({ count: 1, maxAmount: 100 }, 'true', fmt))
})

test('gate: no plan (draft / same venue) or nobody offered -> no warning', () => {
  assert.equal(gate!(null, undefined, fmt), null)
  assert.equal(gate!({ count: 0, maxAmount: 0 }, undefined, fmt), null)
})

test('same city is not a change (no offer, no push); another city opens the offer', () => {
  const t = new Date('2027-02-01T13:30:00Z')
  assert.equal(vcr.scheduleChangeKind({ startAt: t, city: 'Pune' }, { startAt: t, city: 'pune' }), 'none')
  assert.equal(vcr.scheduleChangeKind({ startAt: t, city: 'Pune' }, { startAt: t, city: 'Mumbai' }), 'offer')
})

test('venueMovePending: only a real move of a non-draft event', () => {
  assert.equal(typeof pending, 'function', 'venueMovePending is exported')
  assert.equal(pending!({ status: 'APPROVED', venueId: 'v1' }, 'v2'), true)
  assert.equal(pending!({ status: 'APPROVED', venueId: null }, 'v2'), true)
  assert.equal(pending!({ status: 'APPROVED', venueId: 'v1' }, 'v1'), false)
  assert.equal(pending!({ status: 'DRAFT', venueId: 'v1' }, 'v2'), false)
  assert.equal(pending!({ status: 'APPROVED', venueId: 'v1' }, undefined), false)
  assert.equal(pending!({ status: 'APPROVED', venueId: 'v1' }, ''), false)
})

const route = readFileSync('src/app/api/venue-bookings/route.ts', 'utf8')
test('venue POST: the confirm 409 comes before any write (deleteMany, create, update)', () => {
  const g = route.indexOf('scheduleRefundGate(')
  assert.ok(g > 0, 'route calls scheduleRefundGate')
  for (const w of ['venueBooking.deleteMany', 'venueBooking.create', 'event.update', '$transaction']) {
    const i = route.indexOf(w)
    assert.ok(i > g, `${w} comes after the gate`)
  }
  assert.match(route.slice(g, route.indexOf('venueBooking.deleteMany')), /status: 409/)
})

test('venue POST: plans with the new venue city, skips drafts, reads confirmScheduleRefund', () => {
  assert.match(route, /planScheduleChange\(eventId, await eventSchedule\(event\), await eventSchedule\(\{ \.\.\.event, venueId \}\)/)
  assert.match(route, /event\.status !== 'DRAFT'/)
  assert.match(route, /body\?\.confirmScheduleRefund/)
})

test('venue POST: one notifyScheduleChange, after the change commits, only for a real change', () => {
  const calls = route.match(/notifyScheduleChange\(/g) ?? []
  assert.equal(calls.length, 1)
  assert.ok(route.indexOf('notifyScheduleChange(') > route.lastIndexOf('event.update'))
  assert.match(route, /movePlan && movePlan\.kind !== 'none'/)
})

const lib = readFileSync('src/lib/schedule-change.server.ts', 'utf8')
test('push "from" is what the holder agreed (date saved just before the city move still shows)', () => {
  assert.match(lib, /const base = \{ eventTitle: p\.eventTitle, from, to: p\.plan\.next\.startAt, fromCity,/)
  const push = vcr.scheduleChangePush({ eventTitle: 'Gig', from: new Date('2027-02-01T13:30:00Z'), to: new Date('2027-02-02T13:30:00Z'), fromCity: 'Pune', toCity: 'Mumbai', until: null })
  assert.match(push.body, /^Gig moved from .+ to .+ to Mumbai\.$/)
})

const patch = readFileSync('src/app/api/events/[id]/route.ts', 'utf8')
test('event PATCH: a pending venue move is planned with the new city, in one confirm', () => {
  assert.match(patch, /venueMovePending\(event, body\?\.nextVenueId\)/)
  assert.match(patch, /eventSchedule\(\{ \.\.\.event, venueId: body\.nextVenueId \}\)/)
  const g = patch.indexOf('scheduleRefundGate(')
  assert.ok(g > 0 && g < patch.indexOf('prisma.$transaction(async (tx: any) => {\n    if (schedulePlan'), 'gate before the write')
})

// Batch 3 item 1 (24 Dec 2026) - changed on purpose: the dispatch closes the
// batch 2 gap ("every saved change must send its push exactly once, whatever
// happens to the venue step"). The PATCH now pushes its own date/time change
// even with a venue move pending (city as it is now); the venue request
// pushes only the city move. Before, this asserted the PATCH sent no push.
test('event PATCH: pushes its own date/time change even with a venue move pending, never the pending city', () => {
  assert.match(patch, /if \(schedulePlan && ownScheduleKind !== 'none'\) \{\n\s+const plan = \{ \.\.\.schedulePlan, kind: ownScheduleKind, next: \{ \.\.\.schedulePlan\.next, city: schedulePlan\.old\.city \} \}/)
  assert.doesNotMatch(patch, /!venueMove\) \{/)
})

test('event PATCH: stamps scheduleChangedAt only for its own date/time change, not the pending city', () => {
  assert.match(patch, /scheduleChangedAtData\(ownScheduleKind, changeAt\)/)
  const t = new Date('2027-02-01T13:30:00Z')
  // city-only move pending, same time: this save stamps nothing
  assert.equal(vcr.scheduleChangeKind({ startAt: t, city: 'Pune' }, { startAt: t, city: 'Pune' }), 'none')
})

console.log(`\n${passed} passed, ${failures} failed`)
if (failures > 0) process.exit(1)
