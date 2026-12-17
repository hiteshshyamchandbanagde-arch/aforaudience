// QA walkthrough 30 Nov 2026 (Hitesh) - with tickets closed ("Tickets open
// soon"), a tiered event's box said only "Choose your section": the
// audience could not see the price. Regression shape: on origin/qa
// priceHintWhileClosed does not exist and the event page has no
// data-afa-price-while-closed line, so this fails; on the branch it passes.
//
//   npx tsx scripts/event-price-while-closed.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { priceHintWhileClosed } from '../src/lib/launch-waves-ui'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const base = { bookingPaused: true, isFree: false, isPayAtEntry: false, tierPrices: [300, 200, 500] }

test('closed tiered event: cheapest tier', () => {
  assert.equal(priceHintWhileClosed(base), 200)
})

test('no hint when open, free, pay at entry (its label has the price) or no priced tier', () => {
  assert.equal(priceHintWhileClosed({ ...base, bookingPaused: false }), null)
  assert.equal(priceHintWhileClosed({ ...base, isFree: true }), null)
  assert.equal(priceHintWhileClosed({ ...base, isPayAtEntry: true }), null)
  assert.equal(priceHintWhileClosed({ ...base, tierPrices: [] }), null)
  assert.equal(priceHintWhileClosed({ ...base, tierPrices: [0, NaN] }), null)
})

test('event page renders the hint with the localized "From ₹X"', () => {
  const src = readFileSync('src/app/(public)/events/[id]/EventDetailClientPage.tsx', 'utf8')
  assert.match(src, /const closedPriceHint = priceHintWhileClosed\(\{/)
  assert.match(src, /data-afa-price-while-closed/)
  assert.match(src, /tr\.eventsPage\.priceFrom\.replace\("\{price\}", closedPriceHint/)
})

console.log(`\n${passed} passed`)
