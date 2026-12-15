// BUG-2612-009 - GA seat occupancy self-tests for src/lib/event-occupancy.ts.
// Run with tsx:
//
//   npx tsx scripts/ga-occupancy.test.ts
//
// Why Laugh Show -001 (GA, 100 seats): Tingu 4 + Bandu 4 (pay at entry) +
// Bandu's +1 for Poonam (₹0 comp booking, `seats {}`) showed "99 left"
// (Event.availableSeats, only ever decremented by the +1 path). Live
// occupancy is 9 held -> 91 left.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bookingTierNames } from '../src/lib/booking-tiers'
import { gaAvailable, seatsHeld, seatsHeldBySection, bookingSections, holdsCapacity } from '../src/lib/event-occupancy'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-14T12:00:00Z')
const future = new Date('2026-12-14T12:10:00Z')
const past = new Date('2026-12-14T11:50:00Z')

const tingu = { status: 'CONFIRMED', expiresAt: null, seats: { General: 4 }, plusOnes: 0 }
const bandu = { status: 'CONFIRMED', expiresAt: null, seats: { General: 4 }, plusOnes: 0 }
const poonamPlusOne = { status: 'CONFIRMED', expiresAt: null, seats: {}, plusOnes: 1 }

test('Why Laugh Show -001: Tingu 4 + Bandu 4 + one +1 on 100 -> 91 left', () => {
  assert.equal(gaAvailable({ totalSeats: 100 }, [tingu, bandu, poonamPlusOne], now), 91)
  assert.equal(seatsHeld([tingu, bandu, poonamPlusOne], now), 9)
})

test('a +1 comp booking with empty seats counts as 1 General', () => {
  assert.deepEqual(bookingSections(poonamPlusOne), { General: 1 })
  assert.deepEqual(seatsHeldBySection([tingu, poonamPlusOne], now), { General: 5 })
})

test('a +1 given as PlusOne rows (array) also counts as 1', () => {
  assert.deepEqual(bookingSections({ status: 'CONFIRMED', seats: {}, plusOnes: [{ id: 'p1' }] }), { General: 1 })
})

test('a new +1 booking stored as { General: 1 } counts once, not twice', () => {
  assert.deepEqual(bookingSections({ status: 'CONFIRMED', seats: { General: 1 }, plusOnes: 1 }), { General: 1 })
})

test('a +1 reusing an existing booking adds no extra seat', () => {
  assert.equal(seatsHeld([{ status: 'CONFIRMED', seats: { General: 4 }, plusOnes: 1 }], now), 4)
})

test('empty seats with no +1 (e.g. NUMBERED booking) counts 0 here', () => {
  assert.deepEqual(bookingSections({ status: 'CONFIRMED', seats: {}, plusOnes: 0 }), {})
  assert.deepEqual(bookingSections({ status: 'CONFIRMED', seats: null }), {})
})

test('cancelled bookings are ignored', () => {
  const cancelled = { status: 'CANCELLED', expiresAt: null, seats: { General: 10 }, plusOnes: 0 }
  assert.equal(gaAvailable({ totalSeats: 100 }, [tingu, bandu, poonamPlusOne, cancelled], now), 91)
})

test('expired PENDING is ignored, unexpired / no-expiry PENDING holds', () => {
  const expired = { status: 'PENDING', expiresAt: past, seats: { General: 3 } }
  const live = { status: 'PENDING', expiresAt: future, seats: { General: 2 } }
  const noExpiry = { status: 'PENDING', expiresAt: null, seats: { General: 1 } }
  assert.equal(holdsCapacity(expired, now), false)
  assert.equal(holdsCapacity(live, now), true)
  assert.equal(seatsHeld([expired, live, noExpiry], now), 3)
  assert.equal(holdsCapacity({ status: 'PENDING', expiresAt: past.toISOString(), seats: {} }, now), false)
})

test('tiered GA: sections summed separately', () => {
  const b = { status: 'CONFIRMED', seats: { VIP: 2, General: 3 } }
  assert.deepEqual(seatsHeldBySection([b, poonamPlusOne], now), { VIP: 2, General: 4 })
})

test('never negative; zero / junk quantities ignored', () => {
  assert.equal(gaAvailable({ totalSeats: 5 }, [{ status: 'CONFIRMED', seats: { General: 9 } }], now), 0)
  assert.equal(seatsHeld([{ status: 'CONFIRMED', seats: { General: 0, VIP: 'x' } }], now), 0)
})

// plus-one.ts talks to the DB, so its contract is checked at source level.
const plusOneSrc = readFileSync(new URL('../src/lib/plus-one.ts', import.meta.url), 'utf8')

test('+1 comp booking stores one General seat, not {}', () => {
  assert.match(plusOneSrc, /seats:\s*\{\s*\[PLUS_ONE_SECTION\]:\s*1\s*\}/)
  assert.doesNotMatch(plusOneSrc, /seats:\s*\{\s*\}/)
})

test('+1 path checks capacity with the shared occupancy helper', () => {
  assert.match(plusOneSrc, /seatsHeld\(rows\.map\(toOccupancyBooking\)/)
  assert.match(plusOneSrc, /held \+ 1 > capacity/)
  assert.doesNotMatch(plusOneSrc, /availableSeats:\s*\{\s*decrement/)
})

test('+1 ticket card: tier General, qty 1 (not "—")', () => {
  const seats = bookingSections(poonamPlusOne)
  assert.deepEqual(bookingTierNames(seats, []), ['General'])
  assert.equal(Object.values(seats).reduce((a, n) => a + n, 0), 1)
})

test('My Tickets API and ticket PDF read seats through bookingSections', () => {
  const my = readFileSync(new URL('../src/app/api/bookings/my/route.ts', import.meta.url), 'utf8')
  const pdf = readFileSync(new URL('../src/lib/ticket-delivery.ts', import.meta.url), 'utf8')
  assert.match(my, /seats: bookingSections\(/)
  assert.match(pdf, /seats: bookingSections\(/)
})

console.log(`\n${passed} passed`)
