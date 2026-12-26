// FIX-1 B (24 Dec 2026) - an unrelated edit must not reopen a closed
// schedule-change refund offer. holderRefundOffer used Event.updatedAt as
// "when the schedule changed", so saving a photo or an admin note inside
// the last 24 h reopened an offer that had closed 24 h before the show.
// It now reads Event.scheduleChangedAt, set only by a real date / time /
// city change that opens the offer (event edit, venue moved to another
// city), in the same transaction as the change. Run with tsx:
//
//   npx tsx scripts/schedule-changed-at.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as vcr from '../src/lib/venue-change-refund'
import { eventStartInstant } from '../src/lib/refund-policy'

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

const H = 60 * 60 * 1000
// Show: 1 Feb 2027 19:00 India. The holder agreed to 31 Jan 19:00 (moved a
// day, well ahead: the offer closed 24 h before the new start).
const ev = { date: '2027-02-01T00:00:00.000Z', startTime: '19:00', venue: { city: 'Pune' } }
const START = eventStartInstant(ev.date, ev.startTime)
const booking = { status: 'CONFIRMED', createdAt: '2026-12-01T10:00:00Z', checkedInAt: null, agreedStartAt: new Date(START.getTime() - 24 * H), agreedCity: 'Pune' }
const NOW = new Date(START.getTime() - 3 * H) // inside the last 24 h
const EARLY_CHANGE = new Date(START.getTime() - 10 * 24 * H)
const PHOTO_EDIT = new Date(START.getTime() - 5 * H)

test('[FIX-1 B] a photo edit inside 24 h (updatedAt) keeps the closed offer closed', () => {
  const o = vcr.holderRefundOffer({
    booking,
    event: { ...ev, updatedAt: PHOTO_EDIT, scheduleChangedAt: EARLY_CHANGE } as Parameters<typeof vcr.holderRefundOffer>[0]['event'],
    venueBookings: [],
    now: NOW,
  })
  assert.equal(o.open, false)
})

test('[FIX-1 B] scheduleChangedAt null (never changed late): normal 24 h cutoff, whatever updatedAt says', () => {
  const event = { ...ev, updatedAt: PHOTO_EDIT, scheduleChangedAt: null } as Parameters<typeof vcr.holderRefundOffer>[0]['event']
  assert.equal(vcr.holderRefundOffer({ booking, event, venueBookings: [], now: NOW }).open, false)
  const early = vcr.holderRefundOffer({ booking, event, venueBookings: [], now: new Date(START.getTime() - 25 * H) })
  assert.equal(early.open, true)
  assert.equal(early.open && early.kind === 'schedule_changed' && early.until.getTime(), START.getTime() - 24 * H)
})

test('[FIX-1 B] a real late change (scheduleChangedAt inside 24 h) opens the offer until the start', () => {
  const LATE = new Date(START.getTime() - 6 * H)
  const event = { ...ev, updatedAt: LATE, scheduleChangedAt: LATE } as Parameters<typeof vcr.holderRefundOffer>[0]['event']
  const o = vcr.holderRefundOffer({ booking, event, venueBookings: [], now: NOW })
  assert.equal(o.open, true)
  assert.equal(o.open && o.kind === 'schedule_changed' && o.until.getTime(), START.getTime())
  assert.equal(vcr.holderRefundOffer({ booking, event, venueBookings: [], now: START }).open, false)
})

// The column is written only for a change that opens the offer.
type Stamp = (kind: 'offer' | 'push_only' | 'none', at: Date) => Record<string, Date>
const stamp = (vcr as unknown as { scheduleChangedAtData?: Stamp }).scheduleChangedAtData

test('[FIX-1 B] scheduleChangedAtData: offer sets the column; a push-only move (45 min or less, Batch 4 C) and no change do not', () => {
  assert.equal(typeof stamp, 'function', 'scheduleChangedAtData is exported')
  const at = new Date('2027-01-31T10:00:00.000Z')
  assert.deepEqual(stamp!('offer', at), { scheduleChangedAt: at })
  assert.deepEqual(stamp!('push_only', at), {})
  assert.deepEqual(stamp!('none', at), {})
  const old = { startAt: START, city: 'Pune' }
  assert.deepEqual(stamp!(vcr.scheduleChangeKind(old, { startAt: new Date(START.getTime() + 45 * 60_000), city: 'Pune' }), at), {})
  assert.deepEqual(stamp!(vcr.scheduleChangeKind(old, { startAt: new Date(START.getTime() + 46 * 60_000), city: 'Pune' }), at), { scheduleChangedAt: at })
  assert.deepEqual(stamp!(vcr.scheduleChangeKind(old, { startAt: START, city: 'Mumbai' }), at), { scheduleChangedAt: at })
})

// Wiring: both save sites stamp the column inside the change's transaction.
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('[FIX-1 B] event edit writes scheduleChangedAtData(plan kind) in the transaction\'s event.update', () => {
  const s = src('src/app/api/events/[id]/route.ts')
  const tx = s.slice(s.indexOf('prisma.$transaction'))
  const update = tx.slice(tx.indexOf('tx.event.update'), tx.indexOf('tx.event.update') + 600)
  assert.match(update, /scheduleChangedAtData\(/)
})

test('[FIX-1 B] venue change to another city writes scheduleChangedAtData in the same transaction', () => {
  const s = src('src/app/api/venue-bookings/route.ts')
  const tx = s.slice(s.indexOf('prisma.$transaction'), s.indexOf('prisma.$transaction') + 600)
  assert.match(tx, /tx\.event\.update\([\s\S]*?scheduleChangedAtData\(/)
})

test('[FIX-1 B] the ticket card offer no longer reads updatedAt', () => {
  const s = src('src/lib/venue-change-refund.ts')
  const fn = s.slice(s.indexOf('export function holderRefundOffer'), s.indexOf('export function holderRefundReason'))
  assert.doesNotMatch(fn, /updatedAt/)
  assert.match(fn, /lastChangeAt: p\.event\.scheduleChangedAt/)
})

console.log(`\n${passed} passed, ${failures} failed.`)
if (failures) process.exit(1)
