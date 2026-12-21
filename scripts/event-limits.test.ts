// BUG-2612-020 - event seat/price limits on create AND edit. Self-tests for
// src/lib/event-limits.ts, plus source checks that both API routes and both
// forms use it. Run with tsx:
//
//   npx tsx scripts/event-limits.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkEventLimits, eventLimitMessage, limitErrorFromResponse, venueSeatCapacity, MAX_SEATS_WITHOUT_VENUE, MAX_TICKET_PRICE } from '../src/lib/event-limits'
import { formatINR } from '../src/lib/money-display'
import en from '../src/lib/i18n/dictionaries/en'
import hi from '../src/lib/i18n/dictionaries/hi'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('limits are 10,000 seats without a venue and ₹50,000 per ticket', () => {
  assert.equal(MAX_SEATS_WITHOUT_VENUE, 10_000)
  assert.equal(MAX_TICKET_PRICE, 50_000)
})

test('100 seats at an 80-cap venue -> SEATS_OVER_VENUE_CAPACITY with the exact copy', () => {
  const e = checkEventLimits({ totalSeats: '100', venueCapacity: 80 })
  assert.equal(e?.code, 'SEATS_OVER_VENUE_CAPACITY')
  assert.equal(e?.field, 'totalSeats')
  assert.equal(e?.limit, 80)
  assert.equal(e?.message, 'This venue holds 80. Lower total seats to 80 or fewer.')
})

test('seats equal to venue capacity are fine; 81 is not', () => {
  assert.equal(checkEventLimits({ totalSeats: 80, venueCapacity: 80 }), null)
  assert.equal(checkEventLimits({ totalSeats: 81, venueCapacity: 80 })?.code, 'SEATS_OVER_VENUE_CAPACITY')
})

test('a venue bigger than 10,000 allows more than 10,000 seats', () => {
  assert.equal(checkEventLimits({ totalSeats: 15_000, venueCapacity: 20_000 }), null)
})

test('venue capacity message uses en-IN grouping', () => {
  assert.equal(checkEventLimits({ totalSeats: 200_000, venueCapacity: 150_000 })?.message, 'This venue holds 1,50,000. Lower total seats to 1,50,000 or fewer.')
})

test('no venue: 1..10,000 seats; 100000 and 0 refused', () => {
  assert.equal(checkEventLimits({ totalSeats: 1 }), null)
  assert.equal(checkEventLimits({ totalSeats: 10_000 }), null)
  assert.equal(checkEventLimits({ totalSeats: 10_001 })?.code, 'SEATS_OUT_OF_RANGE')
  assert.equal(checkEventLimits({ totalSeats: '100000', venueCapacity: null })?.code, 'SEATS_OUT_OF_RANGE')
  assert.equal(checkEventLimits({ totalSeats: 0 })?.code, 'SEATS_OUT_OF_RANGE')
  assert.equal(checkEventLimits({ totalSeats: 10.5 })?.code, 'SEATS_OUT_OF_RANGE')
  assert.equal(checkEventLimits({ totalSeats: 'abc' })?.code, 'SEATS_OUT_OF_RANGE')
})

test('seats not sent (edit leaving seats alone) -> no seat check', () => {
  assert.equal(checkEventLimits({ venueCapacity: 80 }), null)
  assert.equal(checkEventLimits({ totalSeats: '' }), null)
})

test('ticket price: ₹0 and ₹50,000 ok, ₹50,001 and ₹13,00,000 refused', () => {
  assert.equal(checkEventLimits({ ticketPrice: '0' }), null)
  assert.equal(checkEventLimits({ ticketPrice: 50_000 }), null)
  const e = checkEventLimits({ ticketPrice: '50001' })
  assert.equal(e?.code, 'TICKET_PRICE_TOO_HIGH')
  assert.equal(e?.field, 'ticketPrice')
  assert.equal(e?.message, 'Ticket price can be at most ₹50,000.')
  assert.equal(checkEventLimits({ ticketPrice: 1_300_000 })?.code, 'TICKET_PRICE_TOO_HIGH')
})

test('negative or non-numeric price -> TICKET_PRICE_INVALID', () => {
  assert.equal(checkEventLimits({ ticketPrice: -1 })?.code, 'TICKET_PRICE_INVALID')
  assert.equal(checkEventLimits({ ticketPrice: 'lots' })?.code, 'TICKET_PRICE_INVALID')
})

test('section (tier) prices obey the same cap, field ticketTiers', () => {
  assert.equal(checkEventLimits({ tierPrices: [500, 50_000] }), null)
  const e = checkEventLimits({ tierPrices: [500, 60_000] })
  assert.equal(e?.code, 'TICKET_PRICE_TOO_HIGH')
  assert.equal(e?.field, 'ticketTiers')
})

test('free events skip the price check but not the seat check', () => {
  assert.equal(checkEventLimits({ isFree: true, ticketPrice: 1_300_000 }), null)
  assert.equal(checkEventLimits({ isFree: true, totalSeats: 100, venueCapacity: 80 })?.code, 'SEATS_OVER_VENUE_CAPACITY')
})

test('seats are checked before price', () => {
  assert.equal(checkEventLimits({ totalSeats: 100, venueCapacity: 80, ticketPrice: 1_300_000 })?.code, 'SEATS_OVER_VENUE_CAPACITY')
})

test('venueSeatCapacity: numbered seat count, else seat-map sections, else capacity', () => {
  assert.equal(venueSeatCapacity({ capacity: 80 }), 80)
  assert.equal(venueSeatCapacity({ capacity: 80, seatingMode: 'NUMBERED', numberedSeatCount: 64 }), 64)
  assert.equal(venueSeatCapacity({ capacity: 80, seatingMode: 'NUMBERED', numberedSeatCount: 0 }), 80)
  assert.equal(venueSeatCapacity({ capacity: 80, seatMap: { sections: [{ seats: 30 }, { seats: '20' }] } }), 50)
  assert.equal(venueSeatCapacity({ capacity: 80, seatMap: { sections: [] } }), 80)
  assert.equal(venueSeatCapacity({ capacity: 80, seatMap: null }), 80)
})

test('form copy (en) matches the server copy for every rule', () => {
  const f = en.organiserDashboard.eventForm
  for (const input of [
    { totalSeats: 100, venueCapacity: 80 },
    { totalSeats: 100_000 },
    { ticketPrice: 1_300_000 },
    { ticketPrice: -5 },
  ]) {
    const e = checkEventLimits(input)!
    assert.equal(eventLimitMessage(e, f, formatINR), e.message)
  }
})

test('form copy (hi) fills both {capacity} slots', () => {
  const msg = eventLimitMessage({ code: 'SEATS_OVER_VENUE_CAPACITY', limit: 80 }, hi.organiserDashboard.eventForm, formatINR)
  assert.doesNotMatch(msg, /\{capacity\}/)
  assert.equal(msg.split('80').length - 1, 2)
})

test('limitErrorFromResponse reads code/field/limit; ignores other 400s', () => {
  assert.deepEqual(limitErrorFromResponse({ error: 'x', code: 'SEATS_OVER_VENUE_CAPACITY', field: 'totalSeats', limit: 80 }), { code: 'SEATS_OVER_VENUE_CAPACITY', field: 'totalSeats', limit: 80 })
  assert.equal(limitErrorFromResponse({ error: 'Missing required fields' }), null)
  assert.equal(limitErrorFromResponse({ code: 'PAID_BOOKINGS_DISABLED' }), null)
  assert.equal(limitErrorFromResponse(null), null)
})

// Wiring: both routes and both forms use the shared validator, and the
// routes answer with a per-rule `code`.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('POST /api/events uses checkEventLimits and returns its code', () => {
  const src = read('src/app/api/events/route.ts')
  assert.match(src, /from '@\/lib\/event-limits'/)
  assert.match(src, /checkEventLimits\(/)
  assert.match(src, /code: limitError\.code/)
  assert.doesNotMatch(src, /MAX_TICKET_PRICE = 10_000_000/)
})

test('PATCH /api/events/[id] uses checkEventLimits and returns its code', () => {
  const src = read('src/app/api/events/[id]/route.ts')
  assert.match(src, /from '@\/lib\/event-limits'/)
  assert.match(src, /checkEventLimits\(/)
  assert.match(src, /code: limitError\.code/)
  assert.doesNotMatch(src, /MAX_TICKET_PRICE_EDIT = 10_000_000/)
})

test('create and edit forms check limits before submitting', () => {
  const create = read('src/app/dashboard/organiser/events/create/page.tsx')
  assert.match(create, /from '@\/lib\/event-limits'/)
  assert.match(create, /checkEventLimits\(/)
  // BUG-2612-042 - the edit form collects every error at once through
  // lib/event-edit-validation, which runs checkEventLimits for seats and price.
  const edit = read('src/app/dashboard/organiser/events/[id]/edit/page.tsx')
  assert.match(edit, /from '@\/lib\/event-limits'/)
  assert.match(edit, /from '@\/lib\/event-edit-validation'/)
  assert.match(edit, /collectEventEditErrors\(/)
  const collector = read('src/lib/event-edit-validation.ts')
  assert.match(collector, /from '\.\/event-limits'/)
  assert.match(collector, /checkEventLimits\(/)
})

console.log(`\n${passed} passed`)
