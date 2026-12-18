// GEN-2612-004 - plain /register sign-ups are asked their role on the last
// welcome screen; the CTA follows the pick. Run with tsx:
//
//   npx tsx scripts/welcome-role.test.ts
//
// Fails on origin/qa (src/lib/welcome-role.ts did not exist).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isPartnerRole, shouldAskWelcomeRole, welcomeFinalCta } from '../src/lib/welcome-role'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('no role, no pick -> browse events', () => {
  assert.deepEqual(welcomeFinalCta(null, null), { href: '/events', kind: 'browse' })
  assert.deepEqual(welcomeFinalCta(undefined, undefined), { href: '/events', kind: 'browse' })
})

test('no role, picks venue -> venue application', () => {
  assert.deepEqual(welcomeFinalCta(null, 'venue'), { href: '/profile?role=venue', kind: 'role', role: 'venue' })
  assert.equal(welcomeFinalCta(null, 'artist').href, '/profile?role=artist')
  assert.equal(welcomeFinalCta(null, 'organiser').href, '/profile?role=organiser')
})

test('no role, picks audience -> browse events', () => {
  assert.equal(welcomeFinalCta(null, 'audience').href, '/events')
})

test('role from sign-up link wins over anything', () => {
  for (const chosen of [null, 'venue', 'organiser', 'audience', 'junk']) {
    assert.equal(welcomeFinalCta('artist', chosen).href, '/profile?role=artist')
  }
})

test('invalid strings -> browse events', () => {
  assert.equal(welcomeFinalCta('admin', null).href, '/events')
  assert.equal(welcomeFinalCta(null, 'ADMIN').href, '/events')
  assert.equal(welcomeFinalCta('', '').href, '/events')
  assert.equal(welcomeFinalCta('Venue', 'venue ').href, '/events')
  assert.equal(welcomeFinalCta(null, '../admin').href, '/events')
})

test('question shown only when no role came from the link', () => {
  assert.equal(shouldAskWelcomeRole(null), true)
  assert.equal(shouldAskWelcomeRole(undefined), true)
  assert.equal(shouldAskWelcomeRole('audience'), true)
  assert.equal(shouldAskWelcomeRole('venue'), false)
  assert.equal(shouldAskWelcomeRole('artist'), false)
})

test('isPartnerRole accepts only artist|organiser|venue', () => {
  assert.equal(isPartnerRole('organiser'), true)
  assert.equal(isPartnerRole('audience'), false)
  assert.equal(isPartnerRole(1), false)
  assert.equal(isPartnerRole(null), false)
})

const ROOT = path.join(__dirname, '..')
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8')

test('PATCH /api/users/me validates intendedRole via isPartnerRole', () => {
  const src = read('src/app/api/users/me/route.ts')
  assert.match(src, /'intendedRole'/)
  assert.match(src, /isPartnerRole\(/)
})

test('WelcomeSequence uses the helper for its final CTA', () => {
  const src = read('src/components/WelcomeSequence.tsx')
  assert.match(src, /welcomeFinalCta\(/)
  assert.match(src, /shouldAskWelcomeRole\(/)
})

test('/profile empty org name: inline error, not the top banner', () => {
  const src = read('src/app/profile/page.tsx')
  assert.match(src, /setOrgNameError\(tr\.profilePage\.enterOrgNameFirst\)/)
  assert.doesNotMatch(src, /setError\(tr\.profilePage\.enterOrgNameFirst\)/)
  assert.match(src, /data-testid="org-name-error"/)
})

console.log(`\n${passed} passed`)
