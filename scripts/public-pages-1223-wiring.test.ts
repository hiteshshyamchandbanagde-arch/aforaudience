// B9 (23 Dec 2026) - wiring checks for the screen-only parts of the B9
// dispatch that have no routable e2e path (server-rendered event page,
// organiser dashboard states). Each fails on origin/qa.
//   npx tsx scripts/public-pages-1223-wiring.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'
import { organiserEventView } from '../src/lib/organiser-event-view'

const read = (p: string) => readFileSync(p, 'utf8')
let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const eventPage = read('src/app/(public)/events/[id]/EventDetailClientPage.tsx')
const orgPage = read('src/app/dashboard/organiser/events/[id]/page.tsx')

test('B9-5: venue-lost page hides section/spots/seat counts and tells holders what to expect', () => {
  assert.match(eventPage, /const venuePaused = bookingSoon === "VENUE"/)
  assert.match(eventPage, /\{!venuePaused && \(<>\s*<div className="afa-event-price-row"/)
  assert.match(eventPage, /tr\.eventDetailPage\.venueChangeHolders/)
  assert.equal(en.eventDetailPage.venueChangeHolders, "Already have a ticket? It stays valid. We'll tell you the new venue or refund you.")
  // Sticky bar: the message alone, wrapping.
  assert.match(eventPage, /\{!venuePaused && <div style=\{\{ minWidth: 0 \}\}>/)
  assert.match(eventPage, /whiteSpace: "normal"/)
})

test('B9-8: card price and spots labels are kept clear of the chat button (data-afa-avoid)', () => {
  const card = read('src/components/EventCard.tsx')
  assert.ok((card.match(/data-afa-avoid=""/g) ?? []).length >= 3, 'SeatStateDot + both card price labels')
  assert.match(read('src/app/HomePageClient.tsx'), /<span data-afa-avoid="" [^>]*>\s*\{eventPriceLabel\(event, tr\)\}/)
})

test('B9-13: a cancelled event shows no Edit Event, Lineup or Check-In; Sales stays', () => {
  // 24 Dec - Edit and Lineup now have separate gates (combined branch): Edit
  // under view.showEdit (false when CANCELLED), Lineup under its own
  // status check. Both must still be hidden on a cancelled event.
  assert.match(orgPage, /const view = organiserEventView\(event\.status\)/)
  assert.match(orgPage, /\{view\.showEdit && \(\s*<Link\s*data-afa-edit-event/)
  assert.equal(organiserEventView('CANCELLED').showEdit, false)
  assert.equal(organiserEventView('APPROVED').showEdit, true)
  assert.match(orgPage, /\{event\.status !== 'CANCELLED' && \(\s*<Link\s*href=\{`\/dashboard\/organiser\/events\/\$\{event\.id\}\/lineup`\}/)
  assert.match(orgPage, /\{event\.status !== 'CANCELLED' && <Link\s*data-afa-checkin-link/)
  assert.match(orgPage, /\/sales`\}/)
})

test('B9-15: Share Poster with a lost venue says it comes back with the new venue', () => {
  assert.match(orgPage, /event\.venueLost \? d\.posterAfterNewVenue/)
  assert.equal(en.organiserDashboard.eventDetail.posterAfterNewVenue, 'Available once you have a new venue.')
  assert.match(read('src/app/api/posters/artist/[performanceId]/route.tsx'), /isEventVenueLost\(performance\.eventId\)/)
})

test('B9-16: the "paid directly, not processed by the platform" note is not shown when online pay is offered', () => {
  assert.match(orgPage, /event\.buyInOnlineOffered \? d\.buyInOnlineNote : d\.buyInDirectNote/)
  assert.match(read('src/app/api/events/[id]/owner/route.ts'), /buyInOnlineOffered/)
  assert.doesNotMatch(en.organiserDashboard.eventDetail.buyInOnlineNote, /not yet processed/)
})

console.log(`\n${passed} passed`)
