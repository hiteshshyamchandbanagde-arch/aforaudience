// BUG-2612-042 - self-tests for src/lib/event-edit-validation.ts. Run with tsx:
//
//   npx tsx scripts/event-edit-validation.test.ts
import assert from 'node:assert/strict'
import { collectEventEditErrors, editErrorToast, editValidationMode, type EditValidationInput, type EditValidationText } from '../src/lib/event-edit-validation'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const T: EditValidationText = {
  seatsOverVenue: 'This venue holds {capacity}. Lower total seats to {capacity} or fewer.',
  seatsOutOfRange: 'Total seats must be a whole number from 1 to {max}.',
  ticketPriceTooHigh: 'Ticket price can be at most {max}.',
  ticketPriceInvalid: 'Ticket price must be a number from ₹0 to {max}.',
  offerBeforePublish: 'Please enter an Offer Amount before publishing, or remove the venue.',
  feeBeforePublish: 'Please enter a Fee per artist before publishing, or choose Free/Buy-in instead.',
  buyInBeforePublish: 'Please enter a Buy-in amount before publishing, or choose Free/Paid instead.',
  offerRequired: 'Enter an Offer Amount, or remove the venue.',
  feeRequired: 'Enter a Fee per artist, or choose Free/Buy-in.',
  buyInRequired: 'Enter a Buy-in amount, or choose Free/Paid.',
  offerTooHigh: "Offer Amount can't exceed {max}.",
  feeTooHigh: "Fee per artist can't exceed {max}.",
  buyInTooHigh: "Buy-in amount can't exceed {max}.",
  missingSectionPrice: 'Please set a price for every section.',
  paidVenueSoonNote: 'Paid venues soon.',
}
const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

const base: EditValidationInput = {
  mode: 'save',
  requireAmounts: true,
  venueId: null,
  bookingAmount: '',
  venueAmountBlockedByWave: false,
  defaultCompensationType: 'FREE',
  defaultFeeAmount: '',
  defaultBuyInAmount: '',
  usingTierPricing: false,
  isFree: false,
  tierPricesMissing: false,
  totalSeats: '50',
  venueCapacity: null,
  ticketPrice: '200',
  tierPrices: [],
}

test('a valid form has no errors and no toast', () => {
  const e = collectEventEditErrors(base, T, money)
  assert.deepEqual(e, [])
  assert.equal(editErrorToast(e, 'save', 'Fix these to save'), null)
})

test('live event: two invalid fields come back together, in form order, without "before publishing"', () => {
  const e = collectEventEditErrors({ ...base, venueId: 'v1', defaultCompensationType: 'PAID', totalSeats: '100', venueCapacity: 80 }, T, money)
  assert.deepEqual(e.map((x) => x.field), ['totalSeats', 'defaultFeeAmount', 'bookingAmount'])
  for (const x of e) assert.ok(!/before publishing/.test(x.message), x.message)
  assert.equal(e[1].message, 'Enter a Fee per artist, or choose Free/Buy-in.')
  assert.equal(editErrorToast(e, 'save', 'Fix these to save'), 'Fix these to save')
})

test('publishing a draft keeps the "before publishing" copy', () => {
  const e = collectEventEditErrors({ ...base, mode: 'publishDraft', defaultCompensationType: 'BUY_IN' }, T, money)
  assert.deepEqual(e, [{ field: 'defaultBuyInAmount', message: T.buyInBeforePublish }])
  assert.equal(editErrorToast(e, 'publishDraft', 'Fix these to save'), T.buyInBeforePublish)
})

test('a draft saved as a draft does not require amounts', () => {
  const e = collectEventEditErrors({ ...base, requireAmounts: false, venueId: 'v1', defaultCompensationType: 'PAID' }, T, money)
  assert.deepEqual(e, [])
})

test('seat and price limits both show', () => {
  const e = collectEventEditErrors({ ...base, totalSeats: '0', ticketPrice: '1300000' }, T, money)
  assert.deepEqual(e.map((x) => x.field), ['totalSeats', 'ticketPrice'])
  assert.equal(e[1].message, 'Ticket price can be at most ₹50,000.')
})

test('tiered pricing: missing section price and too-high amounts', () => {
  const e = collectEventEditErrors({ ...base, usingTierPricing: true, tierPricesMissing: true, ticketPrice: null, defaultFeeAmount: '20000000' }, T, money)
  assert.deepEqual(e.map((x) => x.field), ['ticketTiers', 'defaultFeeAmount'])
  assert.equal(e[1].message, "Fee per artist can't exceed ₹1,00,00,000.")
})

test('wave-blocked venue amount is one error on the offer field', () => {
  const e = collectEventEditErrors({ ...base, venueId: 'v1', bookingAmount: '500', venueAmountBlockedByWave: true }, T, money)
  assert.deepEqual(e, [{ field: 'bookingAmount', message: 'Paid venues soon.' }])
})

test('mode: publishDraft only when a DRAFT is published', () => {
  assert.equal(editValidationMode('DRAFT', true), 'publishDraft')
  assert.equal(editValidationMode('DRAFT', false), 'save')
  assert.equal(editValidationMode('APPROVED', true), 'save')
  assert.equal(editValidationMode(undefined, true), 'save')
})

console.log(`\n${passed} passed`)
