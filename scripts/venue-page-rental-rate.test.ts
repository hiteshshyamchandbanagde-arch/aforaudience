// QA walkthrough 30 Nov 2026 (Hitesh) - the venue owner's page labelled the
// audience ticket price "Price Range", which read like the hire cost, and
// never showed the rental rate organisers pay. Regression shape: on
// origin/qa the label is "Price Range" and there is no rental-rate tile, so
// this fails; on the branch it passes.
//
//   npx tsx scripts/venue-page-rental-rate.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('English label says it is the ticket price', () => {
  assert.equal(en.venueDashboard.venueView.priceRange, 'Ticket Price')
})

test('venue page shows the rental rate (hourly / daily / flexible) with existing localized strings', () => {
  const src = readFileSync('src/app/dashboard/venue/[id]/page.tsx', 'utf8')
  const at = src.indexOf('data-afa-venue-rental-rate')
  assert.ok(at > 0, 'rental rate tile present')
  const tile = src.slice(at, at + 900)
  assert.match(tile, /tr\.venueDashboard\.venueEdit\.rentalRate/)
  assert.match(tile, /statusText\.hourlyRate\.replace\('\{amount\}'/)
  assert.match(tile, /statusText\.dailyRate\.replace\('\{amount\}'/)
  assert.match(tile, /statusText\.flexibleRate/)
})

console.log(`\n${passed} passed`)
