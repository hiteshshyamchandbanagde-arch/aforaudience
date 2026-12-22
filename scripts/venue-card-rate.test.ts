// BUG-2612-046 - self-tests for src/lib/venue-card-rate.ts. Run with tsx:
//
//   npx tsx scripts/venue-card-rate.test.ts
import assert from 'node:assert/strict'
import { venueCardRate } from '../src/lib/venue-card-rate'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const t = {
  hourlyAmount: '{amount}/hr', dailyAmount: '{amount}/day', rateFlexible: 'Flexible',
  hourlyRate: 'Hourly · {amount}/hr', dailyRate: 'Daily · {amount}/day', flexibleRate: 'Flexible rate', rateOnRequest: 'Rate on request',
}
const words = (r: { tile: string | null; line: string | null }, w: string) => `${r.tile ?? ''} ${r.line ?? ''}`.split(w).length - 1

test('GA hourly: "₹2,000/hr" once, "Hourly" never repeated', () => {
  const r = venueCardRate({ seatingMode: 'GENERAL', rateType: 'HOURLY', hourlyRate: 2000 }, t)
  assert.deepEqual(r, { tile: '₹2,000/hr', line: null })
  assert.ok(words(r, 'Hourly') <= 1)
})

test('GA daily: "₹8,000/day", no second line', () => {
  assert.deepEqual(venueCardRate({ seatingMode: 'GENERAL', rateType: 'DAILY', dailyRate: 8000 }, t), { tile: '₹8,000/day', line: null })
})

test('flexible: tile "Flexible", line adds "Rate on request"', () => {
  assert.deepEqual(venueCardRate({ seatingMode: 'GENERAL', rateType: 'FLEXIBLE' }, t), { tile: 'Flexible', line: 'Rate on request' })
})

test('hourly with no rate set falls back to flexible', () => {
  assert.deepEqual(venueCardRate({ rateType: 'HOURLY', hourlyRate: null }, t), { tile: 'Flexible', line: 'Rate on request' })
})

test('numbered venue: no rate tile, full rate line once', () => {
  const r = venueCardRate({ seatingMode: 'NUMBERED', rateType: 'HOURLY', hourlyRate: 2500 }, t)
  assert.deepEqual(r, { tile: null, line: 'Hourly · ₹2,500/hr' })
  assert.equal(words(r, 'Hourly'), 1)
})

console.log(`\n${passed} passed`)
