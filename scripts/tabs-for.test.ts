// BUG-2612-033 - partners lost the Dashboard tab: the primary bottom bar
// (/, /profile, /tickets, messages, /saved) was Discover · Messages ·
// Tickets · Saved · Profile for everyone. Decided (Hitesh 21 Dec, max 5
// tabs): partners get Dashboard in Saved's slot; Audience unchanged; the
// Discover bar and the role work bars unchanged. Run with tsx:
//
//   npx tsx scripts/tabs-for.test.ts
//
// Fails on origin/qa (tabsFor/primaryTabsFor did not exist there).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tabsFor, primaryTabsFor, isPartnerRole } from '../src/components/mobile/tabBarRoutes'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const AUDIENCE_BAR = ['discover', 'messages', 'tickets', 'saved', 'profile']
const PARTNER_BAR = ['discover', 'messages', 'tickets', 'dashboard', 'profile']
const PRIMARY_PAGES = ['/', '/profile', '/profile/', '/tickets', '/dashboard/messages', '/saved', '/dashboard/audience']

test('audience (and signed-out) primary bar is unchanged on every primary page', () => {
  for (const role of ['AUDIENCE', undefined]) {
    for (const p of PRIMARY_PAGES) assert.deepEqual(tabsFor(role, p), AUDIENCE_BAR, `${role} ${p}`)
  }
})

test('every partner role gets Dashboard in place of Saved on every primary page', () => {
  for (const role of ['ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN']) {
    for (const p of PRIMARY_PAGES) assert.deepEqual(tabsFor(role, p), PARTNER_BAR, `${role} ${p}`)
  }
})

test('max 5 tabs on every bar', () => {
  for (const role of ['AUDIENCE', 'ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN', undefined]) {
    for (const p of [...PRIMARY_PAGES, '/events', '/venues', '/dashboard/organiser', '/dashboard/venue', '/dashboard/artist', '/dashboard/admin']) {
      assert.ok(tabsFor(role, p).length <= 5, `${role} ${p}`)
    }
  }
})

test('Discover bar unchanged for everyone (ends with Dashboard)', () => {
  for (const role of ['AUDIENCE', 'ORGANISER', undefined]) {
    assert.deepEqual(tabsFor(role, '/venues'), ['events', 'artists', 'venues', 'wall-of-fame', 'dashboard'])
  }
})

test('venue-owner work bar unchanged', () => {
  assert.deepEqual(tabsFor('VENUE_OWNER', '/dashboard/venue/bookings'), ['my-venues', 'bookings', 'sales', 'requests', 'more'])
})

test('pages with no bar stay empty', () => {
  assert.deepEqual(tabsFor('ORGANISER', '/events/abc'), [])
})

test('isPartnerRole', () => {
  assert.equal(isPartnerRole('AUDIENCE'), false)
  assert.equal(isPartnerRole(undefined), false)
  assert.equal(isPartnerRole('ORGANISER'), true)
  assert.deepEqual(primaryTabsFor('ADMIN'), PARTNER_BAR)
})

test('MobileTabBar renders the primary bar from primaryTabsFor (one source)', () => {
  const src = readFileSync('src/components/mobile/MobileTabBar.tsx', 'utf8')
  assert.match(src, /primaryTabsFor\(role\)/)
})

test('Profile shows a Saved link for partners', () => {
  const src = readFileSync('src/app/profile/page.tsx', 'utf8')
  assert.match(src, /isPartnerRole\(activeRole\)[\s\S]{0,200}href: '\/saved'/)
})

console.log(`\n${passed} passed.`)
