// B9-2 (23 Dec 2026) - self-tests for src/lib/event-city.ts. Regression
// shape: on origin/qa the module does not exist and an event that lost its
// venue (API venue: null) vanished from its city list, so this fails.
//   npx tsx scripts/event-city.test.ts
import assert from 'node:assert/strict'
import { ALL_CITIES, eventCity, matchesCity, publicVenueShape } from '../src/lib/event-city'
import { pickCity, sameCity } from '../src/lib/city-english'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const venue = { id: 'v1', name: 'Blue Frog', address: '12 MG Road', city: 'Pune' }

test('a venue-lost event keeps its city but never the venue name or address', () => {
  const out = publicVenueShape({ id: 'e1', venue }, true)
  assert.equal(out.venue, null)
  assert.equal(out.venueLost, true)
  assert.equal(out.city, 'Pune')
  assert.doesNotMatch(JSON.stringify(out), /Blue Frog|MG Road/)
})
test('a normal event keeps its venue and gains city', () => {
  const out = publicVenueShape({ id: 'e1', venue }, false)
  assert.equal(out.venue, venue)
  assert.equal(out.city, 'Pune')
  assert.equal('venueLost' in out, false)
})
test('the venue-lost event stays under its city', () => {
  const lost = publicVenueShape({ id: 'e1', venue }, true)
  assert.equal(matchesCity(lost, 'Pune'), true)
  assert.equal(matchesCity(lost, 'Mumbai'), false)
  assert.equal(matchesCity(lost, ALL_CITIES), true)
})
test('eventCity reads the venue first, then the separate city, else null', () => {
  assert.equal(eventCity({ venue: { city: 'Delhi' }, city: 'Pune' }), 'Delhi')
  assert.equal(eventCity({ venue: null, city: 'Pune' }), 'Pune')
  assert.equal(eventCity({ venue: null }), null)
  assert.equal(matchesCity({ venue: null }, 'Pune'), false)
  assert.equal(matchesCity({ venue: null }, null), true)
})

test('24 Dec - a Hindi-spelled venue shows under the English city choice, and the reverse', () => {
  assert.equal(matchesCity({ venue: { city: 'नई दिल्ली' } }, 'New Delhi'), true)
  assert.equal(matchesCity({ venue: { city: 'New Delhi' } }, 'नई दिल्ली'), true)
  assert.equal(matchesCity({ venue: null, city: 'मुंबई' }, 'Mumbai'), true)
  assert.equal(matchesCity({ venue: { city: 'बेंगलुरु' } }, 'Bangalore'), true)
  // different cities still do not match (New Delhi is not Delhi)
  assert.equal(matchesCity({ venue: { city: 'नई दिल्ली' } }, 'Delhi'), false)
  assert.equal(matchesCity({ venue: { city: 'नई दिल्ली' } }, 'Mumbai'), false)
})
test('24 Dec - sameCity / pickCity: English name on both sides, list spelling returned', () => {
  assert.equal(sameCity('नई दिल्ली', 'New Delhi'), true)
  assert.equal(sameCity(' new delhi ', 'New Delhi'), true)
  assert.equal(sameCity('Springfield', 'springfield'), true)
  assert.equal(sameCity('', ''), false)
  assert.equal(sameCity(null, 'Pune'), false)
  assert.equal(pickCity(['Mumbai', 'New Delhi'], 'नई दिल्ली'), 'New Delhi')
  assert.equal(pickCity(['Mumbai'], 'नई दिल्ली'), null)
  assert.equal(pickCity(['Mumbai'], null), null)
})

console.log(`\n${passed} passed`)
