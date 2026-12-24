// Batch 3 item 6 (24 Dec) - leftovers of the privacy fix (#869). Regression
// shape: on origin/qa the seats page loads the whole event and venue
// (specialNotesRejectionReason, venue rates), the artist page's tour stops
// load whole events, the public artist page sends Artist.code and
// headlinerNote, and PUBLIC_VENUE_SELECT carries hourlyRate/dailyRate, so
// this fails; on the branch it passes.
//   npx tsx scripts/public-select-leftovers.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as ps from '../src/lib/public-select'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const mod = ps as Record<string, unknown>

test('public event data carries no venue rates (GEN-2612-010)', () => {
  const sel = ps.PUBLIC_VENUE_SELECT as Record<string, unknown>
  for (const k of ['rateType', 'hourlyRate', 'dailyRate', 'minDurationHours']) assert.equal(sel[k], undefined, k)
  assert.equal(sel.name, true)
  assert.equal(sel.city, true)
})

test('the public artist page omits payment details, code and headliner note', () => {
  const omit = mod.PUBLIC_ARTIST_PAGE_OMIT as Record<string, boolean>
  assert.ok(omit, 'PUBLIC_ARTIST_PAGE_OMIT exported')
  for (const k of ['upiId', 'upiQrUrl', 'code', 'headlinerNote']) assert.equal(omit[k], true, k)
  const page = readFileSync('src/app/(public)/artists/[id]/page.tsx', 'utf8')
  assert.match(page, /omit: PUBLIC_ARTIST_PAGE_OMIT/)
})

test("artist page's tour stops select only the card's fields", () => {
  const sel = mod.PUBLIC_TOUR_STOP_SELECT as Record<string, unknown>
  assert.ok(sel, 'PUBLIC_TOUR_STOP_SELECT exported')
  assert.deepEqual(Object.keys(sel).sort(), ['date', 'id', 'startTime', 'title', 'tour', 'venue'])
  const page = readFileSync('src/app/(public)/artists/[id]/page.tsx', 'utf8')
  assert.match(page, /select: PUBLIC_TOUR_STOP_SELECT/)
})

test('seats page: event omits the rejection reason, venue through the public select', () => {
  const page = readFileSync('src/app/(public)/events/[id]/seats/page.tsx', 'utf8')
  assert.match(page, /omit: PUBLIC_EVENT_OMIT/)
  assert.match(page, /venue: \{ select: PUBLIC_VENUE_SELECT \}/)
  assert.ok(!/venue: true/.test(page), 'no whole venue row')
  assert.equal((ps.PUBLIC_EVENT_OMIT as Record<string, boolean>).specialNotesRejectionReason, true)
})

console.log(`\n${passed} passed`)
