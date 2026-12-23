// B6 item 6 - My Tickets: cancelled/refunded tickets in their own
// "Cancelled" section; venue requests: action first, finished under "Past".
//
//   npx tsx scripts/ticket-sections.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TICKET_SECTION_ORDER, ticketSection } from '../src/lib/ticket-sections'
import { splitFinished, splitNeedsResponse } from '../src/lib/venue-pending-card'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const now = new Date('2026-12-23T10:00:00')
const later = (h: number) => new Date(now.getTime() + h * 3600_000)

test('cancelled and refunded tickets go to Cancelled, even today or upcoming', () => {
  assert.equal(ticketSection(later(2), 'CANCELLED', now), 'cancelled')
  assert.equal(ticketSection(later(24 * 30), 'REFUNDED', now), 'cancelled')
  assert.equal(ticketSection(later(-48), 'CANCELLED', now), 'cancelled')
})

test('live tickets keep their date sections', () => {
  assert.equal(ticketSection(later(2), 'CONFIRMED', now), 'today')
  assert.equal(ticketSection(later(24 * 30), 'CONFIRMED', now), 'upcoming')
  assert.equal(ticketSection(later(-1), 'CONFIRMED', now), 'past')
  assert.equal(ticketSection(new Date('2026-12-26T19:00:00'), 'CONFIRMED', now), 'weekend')
})

test('Cancelled is the last section', () => {
  assert.equal(TICKET_SECTION_ORDER[TICKET_SECTION_ORDER.length - 1], 'cancelled')
})

test('My Tickets page uses the helper and labels the section', () => {
  const src = read('src/app/tickets/page.tsx')
  assert.match(src, /ticketSection\(eventStartInstant\(b\), effectiveStatus\(b\)\)/)
  assert.match(src, /cancelled: tr\.ticketsPage\.sectionCancelled/)
})

test('venue requests: needs action first, then open, finished under Past', () => {
  const reqs = [
    { id: 'a', status: 'ACCEPTED', offers: [] },
    { id: 'b', status: 'PENDING', offers: [{ proposedBy: 'ORGANISER' }] },
    { id: 'c', status: 'PENDING', offers: [{ proposedBy: 'VENUE_OWNER' }] },
    { id: 'd', status: 'DECLINED', offers: [] },
    { id: 'e', status: 'EXPIRED', offers: [] },
  ]
  const { needsResponse, rest } = splitNeedsResponse(reqs, 'VENUE_OWNER')
  assert.deepEqual(needsResponse.map((r) => r.id), ['b'])
  const { open, past } = splitFinished(rest)
  assert.deepEqual(open.map((r) => r.id), ['c'])
  assert.deepEqual(past.map((r) => r.id), ['a', 'd', 'e'])
  const src = read('src/app/dashboard/venue-requests/page.tsx')
  assert.match(src, /data-afa-section="past"/)
  assert.match(src, /v\.pastHeading/)
})

console.log(`\n${passed} passed`)
