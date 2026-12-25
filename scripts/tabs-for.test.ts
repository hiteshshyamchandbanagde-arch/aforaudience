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
import { tabsFor, primaryTabsFor, isPartnerRole, profileQuickLinksFor, isTabRootPage } from '../src/components/mobile/tabBarRoutes'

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

// BUG-2612-059 (Hitesh 22 Dec) - partners' Dashboard/Messages rows duplicated
// their phone bar; their quick links are now Saved only (+ Help & FAQ when
// FLAG_FAQ is on). Replaces FIX-1's dashboard+messages+saved expectation.
const REFUND = { id: 'refund-policy', desktop: false }

test('Batch 4 A2 item 7: every role (and signed out) ends with the phone-only Refund policy row', () => {
  for (const role of ['AUDIENCE', 'ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN', undefined]) {
    for (const faq of [false, true]) {
      const rows = profileQuickLinksFor(role, faq)
      assert.deepEqual(rows[rows.length - 1], REFUND, `${role} faq=${faq}`)
      assert.equal(rows.filter((r) => r.id === 'refund-policy').length, 1)
    }
  }
  assert.equal(isTabRootPage('/refund-policy/', 'AUDIENCE'), false, 'not a tab root: the iPhone back arrow shows')
  assert.match(readFileSync('src/app/help/page.tsx', 'utf8'), /<HelpRefundLink \/>/)
  assert.match(readFileSync('src/app/help/HelpRefundLink.tsx', 'utf8'), /href=\{REFUND_POLICY_HREF\}[\s\S]*t\.homePage\.footerRefundPolicy/)
})

test('Profile quick links: every partner role gets Saved only, shown at every width (BUG-2612-059)', () => {
  for (const role of ['ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN']) {
    // Batch 4 A2 item 7 - plus the phone-only Refund policy row, last.
    assert.deepEqual(profileQuickLinksFor(role), [{ id: 'saved', desktop: true }, REFUND], role)
    assert.deepEqual(profileQuickLinksFor(role, false), [{ id: 'saved', desktop: true }, REFUND], role)
  }
})

test('Profile quick links: partners get Help & FAQ after Saved when FLAG_FAQ is on (BUG-2612-059)', () => {
  for (const role of ['ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN']) {
    assert.deepEqual(profileQuickLinksFor(role, true), [
      { id: 'saved', desktop: true },
      { id: 'help', desktop: true },
      REFUND,
    ], role)
  }
})

test('Profile quick links: audience and signed-out unchanged (no Saved row, phone-only)', () => {
  for (const [role, faq] of [['AUDIENCE', false], [undefined, false], ['AUDIENCE', true], [undefined, true]] as const) {
    assert.deepEqual(profileQuickLinksFor(role, faq), [
      { id: 'dashboard', desktop: false },
      { id: 'messages', desktop: false },
      REFUND,
    ], `${role} faq=${faq}`)
  }
})

test('Profile renders its quick links from profileQuickLinksFor, Saved row to /saved', () => {
  const src = readFileSync('src/app/profile/page.tsx', 'utf8')
  assert.match(src, /profileQuickLinksFor\(activeRole, faqOn\)/)
  assert.match(src, /saved: \{[^\n]*href: '\/saved' \}/)
  assert.match(src, /help: \{[^\n]*href: '\/help\/' \}/)
  // Batch 4 A2 item 7 - the footer's text, to the policy page.
  assert.match(src, /'refund-policy': \{[^\n]*title: tr\.homePage\.footerRefundPolicy[^\n]*href: REFUND_POLICY_HREF \}/)
  // The block is only phone-only when no row is a desktop row.
  assert.match(src, /quickLinks\.some\(\(r\) => r\.desktop\) \? undefined : 'lg:hidden'/)
})

console.log(`\n${passed} passed.`)
