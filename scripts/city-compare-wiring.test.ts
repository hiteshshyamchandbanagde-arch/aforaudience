// 24 Dec 2026 - every client-side city comparison uses the English name on
// both sides (sameCity / pickCity in src/lib/city-english.ts). The city list
// offers "New Delhi" while venues may be saved as "नई दिल्ली"; a raw `===`
// hid those shows (public /events filter) and dropped a saved Hindi city
// (events + artist Find gigs auto-select, LocationChip highlight, venues
// grid). Fails on origin/qa: sameCity/pickCity and this wiring do not exist.
//   npx tsx scripts/city-compare-wiring.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('matchesCity compares via sameCity', () => {
  assert.match(read('src/lib/event-city.ts'), /return sameCity\(eventCity\(e\), selected\)/)
})
test('public /events: saved city and chip change pick the list spelling', () => {
  const src = read('src/app/(public)/events/page.tsx')
  assert.match(src, /pickCity\(cityNames, data\?\.city\)/)
  assert.match(src, /pickCity\(cities\.map\(\(c\) => c\.city\), city\) \?\? "All Cities"/)
  assert.doesNotMatch(src, /cityNames\.includes\(data\.city\)/)
})
test('artist Find gigs: saved city goes through pickCity before auto-apply', () => {
  const src = read('src/app/dashboard/artist/events/page.tsx')
  assert.match(src, /const pick = pickCity\(cityNames, data\?\.city\)/)
  assert.match(src, /candidate: pick/)
  assert.doesNotMatch(src, /autoCityRef\.current = data\.city/)
})
test('LocationChip highlights the saved city by English name', () => {
  assert.match(read('src/components/LocationChip.tsx'), /selected=\{sameCity\(c\.city, location\?\.city\)\}/)
})
test('venues grid: English options, filter and saved city by English name', () => {
  const src = read('src/app/venues/VenuesGridClient.tsx')
  assert.match(src, /englishCityName\(v\.city\), v\.country/)
  assert.match(src, /sameCity\(v\.city, selectedCity\)/)
  assert.match(src, /pickCity\(cities, defaultCity\)/)
  assert.doesNotMatch(src, /v\.city === selectedCity/)
})

console.log(`\n${passed} passed`)
