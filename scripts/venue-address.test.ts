// BUG-2612-003 - self-tests for src/lib/venue-address.ts. Run with tsx:
//
//   npx tsx scripts/venue-address.test.ts
import assert from 'node:assert/strict'
import { formatVenueAddress } from '../src/lib/venue-address'
import { buildDirectionsUrl } from '../src/lib/maps-url'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const places = 'Lane 5, Koregaon Park, Pune, Maharashtra 411001, India'

test('Places-style address already containing city + state is unchanged', () => {
  assert.equal(formatVenueAddress({ address: places, city: 'Pune', state: 'Maharashtra' }), places)
})

test('match is case-insensitive and trims', () => {
  assert.equal(formatVenueAddress({ address: places, city: '  pune ', state: 'MAHARASHTRA' }), places)
})

test('short address gets city and state appended', () => {
  assert.equal(
    formatVenueAddress({ address: 'Shop 4, FC Road', city: 'Pune', state: 'Maharashtra' }),
    'Shop 4, FC Road, Pune, Maharashtra',
  )
})

test('null state: only city appended', () => {
  assert.equal(formatVenueAddress({ address: 'Shop 4, FC Road', city: 'Pune', state: null }), 'Shop 4, FC Road, Pune')
})

test('city as a substring of another word does not count', () => {
  assert.equal(
    formatVenueAddress({ address: '12 Punekar Lane', city: 'Pune', state: 'Maharashtra' }),
    '12 Punekar Lane, Pune, Maharashtra',
  )
})

test('address with city but not state gets only the state', () => {
  assert.equal(
    formatVenueAddress({ address: 'FC Road, Pune', city: 'Pune', state: 'Maharashtra' }),
    'FC Road, Pune, Maharashtra',
  )
})

test('withState: false never appends the state', () => {
  assert.equal(
    formatVenueAddress({ address: 'Shop 4, FC Road', city: 'Pune', state: 'Maharashtra' }, { withState: false }),
    'Shop 4, FC Road, Pune',
  )
})

test('empty / null address falls back to city, state', () => {
  assert.equal(formatVenueAddress({ address: null, city: 'Pune', state: 'Maharashtra' }), 'Pune, Maharashtra')
  assert.equal(formatVenueAddress({ address: '  ', city: null, state: null }), '')
})

test('regex characters in city are matched literally', () => {
  assert.equal(formatVenueAddress({ address: 'Main St', city: 'St. (Test)', state: null }), 'Main St, St. (Test)')
})

test('directions fallback query does not repeat the city', () => {
  const url = buildDirectionsUrl({ address: places, city: 'Pune' })
  assert.equal(decodeURIComponent(url.split('query=')[1]), places)
})

console.log(`\n${passed} venue-address self-tests passed`)
