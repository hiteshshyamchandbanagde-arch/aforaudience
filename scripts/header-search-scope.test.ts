// BUG-2612-034 - self-tests for src/lib/header-search-scope.ts (the
// header search follows the page). Run: npx tsx scripts/header-search-scope.test.ts
// Fails on origin/qa: the mapper did not exist and MobileTopBar always
// pushed /events?search=.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { headerSearchScope, headerSearchHref, isScopeListRoute } from '../src/lib/header-search-scope'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('venues list and venue pages search venues', () => {
  for (const p of ['/venues', '/venues/', '/venues/abc123']) assert.equal(headerSearchScope(p), 'venues', p)
})

test('artists list and artist pages search artists', () => {
  for (const p of ['/artists', '/artists/', '/artists/a1']) assert.equal(headerSearchScope(p), 'artists', p)
})

test('everywhere else searches events (unchanged)', () => {
  for (const p of ['/', '/events', '/events/e1', '/profile', '/wall-of-fame', '/venuesx', '/dashboard/venue', '/for-artists', null]) {
    assert.equal(headerSearchScope(p), 'events', String(p))
  }
})

test('hrefs: venues/artists use ?q=, events keep ?search=', () => {
  assert.equal(headerSearchHref('venues', ' Delhi '), '/venues?q=Delhi')
  assert.equal(headerSearchHref('artists', 'A & B'), '/artists?q=A%20%26%20B')
  assert.equal(headerSearchHref('events', 'jazz'), '/events?search=jazz')
})

test('list routes filter in place; detail pages navigate', () => {
  assert.equal(isScopeListRoute('/venues/'), true)
  assert.equal(isScopeListRoute('/artists'), true)
  assert.equal(isScopeListRoute('/events'), true)
  assert.equal(isScopeListRoute('/venues/abc'), false)
  assert.equal(isScopeListRoute('/'), false)
})

test('MobileTopBar uses the mapper, not a hard-coded /events push', () => {
  const src = readFileSync('src/components/mobile/MobileTopBar.tsx', 'utf8')
  assert.match(src, /headerSearchHref\(/)
  assert.doesNotMatch(src, /router\.push\(`\/events\?search=/)
})

test('/venues reads the shared q and listens to the header search', () => {
  const src = readFileSync('src/app/venues/VenuesGridClient.tsx', 'utf8')
  assert.match(src, /MOBILE_SEARCH_EVENT/)
  assert.match(src, /get\('q'\)/)
})

console.log(`\n${passed} passed.`)
