// B7 item 4 (23 Dec) - "You're going as a guest" for an event that lost
// its venue showed the old venue. Same rule as the buyer's card: hide it
// and say "Venue change in progress"; also the guest PDF and the request
// card (both read /api/companions/mine).
//
//   npx tsx scripts/guest-venue-lost.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hideLostVenue, ticketVenueFields, VENUE_CHANGE_LABEL } from '../src/lib/venue-lost'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const tag = { id: 't1', booking: { id: 'b1', event: { id: 'e1', title: 'Show', venue: { name: 'Old Hall', city: 'Pune' } } } }

test('a lost venue is hidden and flagged on the guest row', () => {
  const out = hideLostVenue(tag, new Set(['e1'])) as any
  assert.equal(out.booking.event.venue, null)
  assert.equal(out.booking.event.venueLost, true)
  assert.equal(JSON.stringify(out).includes('Old Hall'), false)
})

test('a venue that is not lost is untouched', () => {
  assert.equal(hideLostVenue(tag, new Set(['other'])), tag)
})

test('guest PDF venue fields: "Venue change in progress", no old name', () => {
  assert.deepEqual(ticketVenueFields({ name: 'Old Hall', city: 'Pune' }, true), { venueName: VENUE_CHANGE_LABEL, venueCity: null })
  assert.deepEqual(ticketVenueFields({ name: 'Old Hall', city: 'Pune' }, false), { venueName: 'Old Hall', venueCity: 'Pune' })
  assert.deepEqual(ticketVenueFields(null, false), { venueName: null, venueCity: null })
})

test('the APIs and the guest card use the rule', () => {
  assert.match(read('src/app/api/companions/mine/route.ts'), /hideLostVenue\(t, lost\)/)
  assert.match(read('src/app/api/companions/[tagId]/ticket/route.ts'), /ticketVenueFields\(b\.event\.venue, await isEventVenueLost\(b\.event\.id\)\)/)
  const page = read('src/app/tickets/page.tsx')
  const at = page.indexOf('data-afa-guest-venue-change')
  assert.ok(at > 0)
  assert.match(page.slice(at - 200, at), /t\.booking\.event\.venueLost/)
})

console.log(`\n${passed} passed`)
