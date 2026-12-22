// GEN-2612-010 - self-tests for src/lib/venue-rates.ts (who sees venue
// rental rates, and the "from" amount).
//   npx tsx scripts/venue-rates.test.ts
import assert from 'node:assert/strict'
import { canSeeVenueRates, redactVenueRates, venueRateAccess, venueRateSummary, type RateViewer } from '../src/lib/venue-rates'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const venue = { ownerUserId: 'owner-1' }
const u = (role: string, organiserApproved: boolean | null, userId = 'u1'): RateViewer => ({ userId, role, organiserApproved })

test('logged out -> guest, no rates', () => {
  assert.equal(venueRateAccess(null, venue), 'guest')
  assert.equal(canSeeVenueRates(null, venue), false)
})
test('audience (no organiser row) -> guest', () => {
  assert.equal(venueRateAccess(u('AUDIENCE', null), venue), 'guest')
  assert.equal(canSeeVenueRates(u('AUDIENCE', null), venue), false)
})
test('artist / other venue owner without organiser approval -> guest', () => {
  assert.equal(venueRateAccess(u('ARTIST', null), venue), 'guest')
  assert.equal(venueRateAccess(u('VENUE_OWNER', null, 'someone-else'), venue), 'guest')
})
test('pending organiser -> pending, no rates', () => {
  assert.equal(venueRateAccess(u('AUDIENCE', false), venue), 'pending')
  assert.equal(venueRateAccess(u('ORGANISER', false), venue), 'pending')
  assert.equal(canSeeVenueRates(u('ORGANISER', false), venue), false)
})
test('approved organiser -> rates (whatever User.role says)', () => {
  assert.equal(canSeeVenueRates(u('ORGANISER', true), venue), true)
  assert.equal(canSeeVenueRates(u('AUDIENCE', true), venue), true)
  assert.equal(canSeeVenueRates(u('ARTIST', true), venue), true)
})
test("the venue's own owner -> rates, even if not an organiser", () => {
  assert.equal(canSeeVenueRates(u('VENUE_OWNER', null, 'owner-1'), venue), true)
  assert.equal(canSeeVenueRates(u('VENUE_OWNER', false, 'owner-1'), venue), true)
})
test('admin -> rates', () => {
  assert.equal(canSeeVenueRates(u('ADMIN', null), venue), true)
})
test('a venue with no owner never matches a user by accident', () => {
  assert.equal(canSeeVenueRates(u('AUDIENCE', null, ''), { ownerUserId: null }), false)
  assert.equal(canSeeVenueRates(u('AUDIENCE', null, ''), { ownerUserId: '' }), false)
})

test('HOURLY: base rate when no day overrides', () => {
  assert.deepEqual(venueRateSummary({ rateType: 'HOURLY', hourlyRate: 2000, dailyRate: null, dayRates: [] }), { kind: 'hourly', from: 2000 })
})
test('HOURLY: "from" is the lowest of base and day overrides', () => {
  const s = venueRateSummary({ rateType: 'HOURLY', hourlyRate: 2000, dailyRate: 9000, dayRates: [{ hourlyRate: 3000, dailyRate: null }, { hourlyRate: 1500, dailyRate: null }] })
  assert.deepEqual(s, { kind: 'hourly', from: 1500 })
})
test('DAILY uses daily rates only', () => {
  const s = venueRateSummary({ rateType: 'DAILY', hourlyRate: 100, dailyRate: 12000, dayRates: [{ hourlyRate: 50, dailyRate: 15000 }] })
  assert.deepEqual(s, { kind: 'daily', from: 12000 })
})
test('DAILY with only an override', () => {
  assert.deepEqual(venueRateSummary({ rateType: 'DAILY', hourlyRate: null, dailyRate: null, dayRates: [{ hourlyRate: null, dailyRate: 8000 }] }), { kind: 'daily', from: 8000 })
})
test('FLEXIBLE / unset / no positive rate -> on request', () => {
  assert.deepEqual(venueRateSummary({ rateType: 'FLEXIBLE', hourlyRate: 2000, dailyRate: 9000, dayRates: [] }), { kind: 'request' })
  assert.deepEqual(venueRateSummary({ rateType: null, hourlyRate: 2000, dailyRate: null, dayRates: [] }), { kind: 'request' })
  assert.deepEqual(venueRateSummary({ rateType: 'HOURLY', hourlyRate: null, dailyRate: 5000, dayRates: [] }), { kind: 'request' })
  assert.deepEqual(venueRateSummary({ rateType: 'HOURLY', hourlyRate: 0, dailyRate: null, dayRates: [{ hourlyRate: -5, dailyRate: null }] }), { kind: 'request' })
  assert.deepEqual(venueRateSummary({ rateType: 'DAILY', hourlyRate: null, dailyRate: Number.NaN, dayRates: [] }), { kind: 'request' })
})

test('redactVenueRates blanks the numbers, keeps everything else', () => {
  const v = { id: 'v1', name: 'Hall', rateType: 'HOURLY', hourlyRate: 2000, dailyRate: 9000, dayRates: [{ hourlyRate: 1500 }] }
  const r = redactVenueRates(v)
  assert.deepEqual(r, { id: 'v1', name: 'Hall', rateType: 'HOURLY', hourlyRate: null, dailyRate: null, dayRates: [] })
  assert.equal(v.hourlyRate, 2000, 'input not mutated')
  assert.ok(!JSON.stringify(r).match(/2000|9000|1500/))
})
test('redactVenueRates without dayRates does not add the key', () => {
  assert.ok(!('dayRates' in redactVenueRates({ hourlyRate: 1, dailyRate: 2 })))
})

console.log(`\n${passed} passed`)
