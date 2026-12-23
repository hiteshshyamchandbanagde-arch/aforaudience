// B1 / 23 Dec 2026 (P0) - self-tests for src/lib/venue-lost.ts: an event
// whose CONFIRMED venue booking was cancelled stops selling until a new
// booking is CONFIRMED; events that never had a venue booking keep selling.
// Regression shape: on origin/qa the module does not exist, so this fails
// (QA: "Mausami ki Masti" kept "Select tickets" after cancelConfirmed).
//
//   npx tsx scripts/venue-lost.test.ts
import assert from 'node:assert/strict'
import {
  artistVenueLostPush,
  holderVenueLostPush,
  isVenueLost,
  organiserVenueLostPush,
  publicVenueOrNull,
  venueLostBody,
  venueLostCaptureAction,
  VENUE_LOST_MESSAGE,
} from '../src/lib/venue-lost'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ev = { id: 'e1' }
const confirmedThenCancelled = { status: 'CANCELLED', confirmedAt: '2026-12-20T10:00:00Z' }

test('QA case: the only confirmed booking was cancelled -> lost', () => {
  assert.equal(isVenueLost(ev, [confirmedThenCancelled]), true)
})

test('no venue booking at all (own venue, seeded event) -> keeps selling', () => {
  assert.equal(isVenueLost(ev, []), false)
  assert.equal(isVenueLost(ev, null), false)
})

test('a request declined before it was ever confirmed -> not lost', () => {
  assert.equal(isVenueLost(ev, [{ status: 'CANCELLED', confirmedAt: null }]), false)
  assert.equal(isVenueLost(ev, [{ status: 'CANCELLED' }]), false)
})

test('a new CONFIRMED booking reopens sales by itself', () => {
  assert.equal(isVenueLost(ev, [confirmedThenCancelled, { status: 'CONFIRMED', confirmedAt: '2026-12-22T10:00:00Z' }]), false)
})

test('a new PENDING request does not reopen sales yet', () => {
  assert.equal(isVenueLost(ev, [confirmedThenCancelled, { status: 'PENDING', confirmedAt: null }]), true)
})

test('confirmed and live -> not lost', () => {
  assert.equal(isVenueLost(ev, [{ status: 'CONFIRMED', confirmedAt: '2026-12-20T10:00:00Z' }]), false)
})

test('REFUNDED after confirm also counts as lost', () => {
  assert.equal(isVenueLost(ev, [{ status: 'REFUNDED', confirmedAt: new Date() }]), true)
})

test('409 body carries the exact message', () => {
  assert.equal(venueLostBody().error, 'Venue change in progress. Ticket sales are paused.')
  assert.equal(VENUE_LOST_MESSAGE, venueLostBody().error)
  assert.equal(venueLostBody().code, 'VENUE_CHANGE')
})

test('organiser push names the event, date, tickets sold and opens the event page', () => {
  const p = organiserVenueLostPush({ eventId: 'e1', eventTitle: 'Mausami ki Masti', dateLabel: '30 Jan 2027', ticketsSold: 12 })
  assert.match(p.title, /Mausami ki Masti/)
  assert.match(p.body, /30 Jan 2027/)
  assert.match(p.body, /12 tickets are sold/)
  assert.match(p.body, /Choose another venue or cancel the event/)
  assert.equal(p.url, '/dashboard/organiser/events/e1')
  assert.match(organiserVenueLostPush({ eventId: 'e1', eventTitle: 'X', dateLabel: 'd', ticketsSold: 1 }).body, /1 ticket is sold/)
})

test('holder push: ticket stays valid, refund if cancelled', () => {
  const p = holderVenueLostPush({ eventTitle: 'Mausami ki Masti', url: '/tickets' })
  assert.equal(p.body, "Venue change for Mausami ki Masti. The organiser is finding a new venue. Your ticket stays valid; we'll tell you the new venue or refund you if the show is cancelled.")
  assert.match(artistVenueLostPush({ eventTitle: 'M', url: '/x' }).body, /finding a new venue/)
})

test('public page hides the cancelled venue while lost', () => {
  const v = { name: 'Old Hall', address: '1 Road' }
  assert.equal(publicVenueOrNull(v, true), null)
  assert.equal(publicVenueOrNull(v, false), v)
  assert.equal(publicVenueOrNull(undefined, false), null)
})

test('FIX-1: capture after venue lost leaves a CONFIRMED ticket valid', () => {
  assert.equal(venueLostCaptureAction('CONFIRMED', true), 'none')
  assert.equal(venueLostCaptureAction('CONFIRMED', false), 'none')
})

test('FIX-1: PENDING is cancelled and refunded only when the venue is lost', () => {
  assert.equal(venueLostCaptureAction('PENDING', true), 'cancel_and_refund')
  assert.equal(venueLostCaptureAction('PENDING', false), 'none')
})

test('FIX-1: CANCELLED/REFUNDED keep the one-time refund when the venue is lost', () => {
  assert.equal(venueLostCaptureAction('CANCELLED', true), 'refund_only')
  assert.equal(venueLostCaptureAction('REFUNDED', true), 'refund_only')
  assert.equal(venueLostCaptureAction('CANCELLED', false), 'none')
  assert.equal(venueLostCaptureAction('REFUNDED', false), 'none')
  assert.equal(venueLostCaptureAction(undefined, true), 'none')
})

console.log(`\n${passed} passed`)
