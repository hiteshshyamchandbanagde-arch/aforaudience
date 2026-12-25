// Batch 3 item 7 (24 Dec) - iOS installed app had no way back. Regression
// shape: on origin/qa src/lib/ios-back.ts does not exist and the top bar has
// no back arrow, so this fails; on the branch it passes.
//   npx tsx scripts/ios-back.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hasInAppPrevious, isIosDevice, nextNavStack, sectionRoot, showIosBack, startsAtLeftEdge, IOS_EDGE_SWIPE_PX } from '../src/lib/ios-back'
import { isTabRootPage, ROLE_BAR_MORE_TABS } from '../src/components/mobile/tabBarRoutes'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'

test('iOS detection: iPhone, iPadOS (Mac UA + touch), not Android or a real Mac', () => {
  assert.equal(isIosDevice(IPHONE, 'iPhone', 5), true)
  assert.equal(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true)
  assert.equal(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0), false)
  assert.equal(isIosDevice(ANDROID, 'Linux armv8l', 5), false)
})

test('shown only when installed AND iOS AND not a root page AND no BackLink', () => {
  const base = { standalone: true, ios: true, pathname: '/events/abc', backLinkOnPage: false }
  assert.equal(showIosBack(base), true)
  assert.equal(showIosBack({ ...base, standalone: false }), false, 'browser tab')
  assert.equal(showIosBack({ ...base, ios: false }), false, 'Android')
  assert.equal(showIosBack({ ...base, backLinkOnPage: true }), false, 'never twice')
  for (const root of ['/', '/events', '/artists', '/venues', '/tickets', '/profile', '/dashboard/messages', '/dashboard/admin', '/dashboard/organiser', '/dashboard/artist']) {
    assert.equal(showIosBack({ ...base, pathname: root, role: 'ADMIN' }), false, root)
  }
  for (const inner of ['/events/abc', '/artists/x', '/dashboard/messages/t1', '/dashboard/organiser/events/e1', '/checkout/b1', '/my-feedback']) {
    assert.equal(showIosBack({ ...base, pathname: inner, role: 'ORGANISER' }), true, inner)
  }
})

test('isTabRootPage: exact bar routes only, trailing slash tolerated', () => {
  assert.equal(isTabRootPage('/events/', undefined), true)
  assert.equal(isTabRootPage('/dashboard/venue/bookings', 'VENUE_OWNER'), true)
  assert.equal(isTabRootPage('/dashboard/venue/v1', 'VENUE_OWNER'), false)
  assert.equal(isTabRootPage('/events/abc', undefined), false)
})

test('section root when opened directly: never leaves the app', () => {
  assert.equal(sectionRoot('/events/abc'), '/events')
  assert.equal(sectionRoot('/artists/x/'), '/artists')
  assert.equal(sectionRoot('/dashboard/organiser/events/e1/lineup'), '/dashboard/organiser')
  assert.equal(sectionRoot('/dashboard/messages/t1'), '/dashboard/messages')
  assert.equal(sectionRoot('/tickets/t1'), '/tickets')
  assert.equal(sectionRoot('/checkout/b1'), '/')
  assert.equal(sectionRoot('/my-feedback'), '/')
  assert.equal(sectionRoot(null), '/')
})

test('in-app trail: forward pushes, back pops, reload keeps', () => {
  let s: string[] = []
  s = nextNavStack(s, '/events')
  assert.equal(hasInAppPrevious(s), false, 'opened directly')
  s = nextNavStack(s, '/events/abc')
  assert.deepEqual(s, ['/events', '/events/abc'])
  assert.equal(hasInAppPrevious(s), true)
  assert.deepEqual(nextNavStack(s, '/events/abc'), s, 'reload')
  s = nextNavStack(s, '/events')
  assert.deepEqual(s, ['/events'], 'back')
  assert.equal(nextNavStack(Array.from({ length: 60 }, (_, i) => `/p${i}`), '/x').length, 50)
})

test('left-edge touches (< 24 px) are left to the iOS back swipe', () => {
  assert.equal(IOS_EDGE_SWIPE_PX, 24)
  assert.equal(startsAtLeftEdge(0), true)
  assert.equal(startsAtLeftEdge(23), true)
  assert.equal(startsAtLeftEdge(24), false)
  for (const f of ['src/components/admin/FeedbackDetailPanel.tsx', 'src/app/my-feedback/page.tsx', 'src/app/(public)/artists/[id]/ArtistProfileClientPage.tsx']) {
    assert.match(readFileSync(f, 'utf8'), /if \(startsAtLeftEdge\(e\.touches\[0\]\.clientX\)\)/, f)
  }
})

test('the arrow is mounted in the mobile top bar, 44x44, labelled in all 12 dictionaries', () => {
  assert.match(readFileSync('src/components/mobile/MobileTopBar.tsx', 'utf8'), /<IosBackArrow \/>/)
  const c = readFileSync('src/components/mobile/IosBackArrow.tsx', 'utf8')
  assert.match(c, /width: '44px'/)
  assert.match(c, /height: '44px'/)
  assert.match(c, /aria-label=\{t\.nav\.goBack\}/)
  for (const l of ['bn', 'de', 'en', 'es', 'fr', 'gu', 'hi', 'kn', 'ml', 'mr', 'ta', 'te']) {
    assert.match(readFileSync(`src/lib/i18n/dictionaries/${l}.ts`, 'utf8'), /\n    goBack: "[^"]+",/, l)
  }
  assert.match(readFileSync('src/components/BackLink.tsx', 'utf8'), /registerBackLink\(\)/)
})

// 25 Dec 2026 item 2 - a root is only a page with its OWN visible bar item.
// On origin/qa every exact bar route was a root, so the "More" pages below
// (admin Feedback included) had no arrow and no BackLink: no way back.
test('back rule per role: visible bar items are roots, "More" pages and item-less pages get the arrow', () => {
  const roots: Record<string, string[]> = {
    ADMIN: ['/dashboard/admin', '/dashboard/admin/bookings', '/dashboard/admin/revenue', '/dashboard/admin/users'],
    ORGANISER: ['/dashboard/organiser', '/dashboard/organiser/events/create', '/dashboard/organiser/sales', '/dashboard/venue-requests'],
    VENUE_OWNER: ['/dashboard/venue', '/dashboard/venue/bookings', '/dashboard/venue/sales', '/dashboard/venue-requests'],
    ARTIST: ['/dashboard/artist', '/dashboard/artist/events', '/dashboard/artist/edit', '/dashboard/artist/corporate-inquiries'],
    AUDIENCE: ['/', '/events', '/tickets', '/saved', '/profile', '/dashboard/messages'],
  }
  const arrow: Record<string, string[]> = {
    ADMIN: ['/dashboard/admin/feedback', '/dashboard/admin/artists', '/dashboard/admin/diary', '/dashboard/admin/settings', '/dashboard/admin/design-system'],
    ORGANISER: ['/dashboard/organiser/payouts', '/dashboard/organiser/tours', '/dashboard/organiser/edit'],
    VENUE_OWNER: ['/dashboard/venue/create', '/dashboard/venue/edit'],
    ARTIST: [],
    AUDIENCE: ['/dashboard/audience'],
  }
  const base = { standalone: true, ios: true, backLinkOnPage: false }
  for (const [role, list] of Object.entries(roots)) {
    for (const p of list) {
      assert.equal(isTabRootPage(p, role), true, `${role} ${p} is a root`)
      assert.equal(showIosBack({ ...base, pathname: p, role }), false, `${role} ${p} no arrow`)
    }
  }
  for (const [role, list] of Object.entries(arrow)) {
    for (const p of list) {
      assert.equal(isTabRootPage(p, role), false, `${role} ${p} is not a root`)
      assert.equal(showIosBack({ ...base, pathname: p, role }), true, `${role} ${p} shows the arrow`)
    }
  }
  // Saved is a bar item for audience only; partners reach it from Profile.
  assert.equal(isTabRootPage('/saved', 'AUDIENCE'), true)
  assert.equal(isTabRootPage('/saved', 'ADMIN'), false)
})

test('ROLE_BAR_MORE_TABS matches MobileTabBar\'s More sheets', () => {
  const bar = readFileSync('src/components/mobile/MobileTabBar.tsx', 'utf8')
  const ids = (name: string) => {
    const m = bar.match(new RegExp(`const ${name}: MoreItemDef\\[\\] = \\[([\\s\\S]*?)\\n  \\]`))
    assert.ok(m, name)
    return [...m[1].matchAll(/id: '([^']+)'/g)].map((x) => x[1])
  }
  assert.deepEqual(ids('organiserMoreItems'), ROLE_BAR_MORE_TABS.ORGANISER)
  assert.deepEqual(ids('venueOwnerMoreItems'), ROLE_BAR_MORE_TABS.VENUE_OWNER)
  assert.deepEqual(ids('adminMoreItems'), ROLE_BAR_MORE_TABS.ADMIN)
})

console.log(`\n${passed} passed`)
