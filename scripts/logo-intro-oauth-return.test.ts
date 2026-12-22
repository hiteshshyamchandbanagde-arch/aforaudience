// S1 (22 Dec 2026) item 2 - the logo intro must not replay when Razorpay
// OAuth sends the user back (callback -> /dashboard/...?razorpay=connected),
// nor on any in-app redirect; only on a real first visit.
// Regression shape: on origin/qa isInAppReturn / IN_APP_RETURN_INLINE_JS do
// not exist and shouldShowLogoIntro plays whenever sessionStorage is empty
// (e.g. the OAuth return in a fresh tab), so this fails; on the branch it passes.
//
//   npx tsx scripts/logo-intro-oauth-return.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { connectReturnPath } from '../src/lib/razorpay-oauth'
import { IN_APP_RETURN_INLINE_JS, isInAppReturn, shouldShowLogoIntro } from '../src/lib/new-logo-preview'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ORIGIN = 'https://qa.aforaudience.com'

test('every OAuth return path carries the ?razorpay= marker the intro checks', () => {
  for (const role of ['organiser', 'venue'] as const)
    for (const outcome of ['connected', 'denied', 'failed'] as const) {
      const path = connectReturnPath(role, outcome)
      assert.equal(isInAppReturn(path.slice(path.indexOf('?')), '', ORIGIN), true, path)
    }
})

test('Razorpay or same-site referrer = in-app return; other / no referrer = not', () => {
  assert.equal(isInAppReturn('', 'https://auth.razorpay.com/authorize?x=1', ORIGIN), true)
  assert.equal(isInAppReturn('', 'https://razorpay.com/', ORIGIN), true)
  assert.equal(isInAppReturn('', `${ORIGIN}/api/razorpay/oauth/callback?code=1`, ORIGIN), true)
  assert.equal(isInAppReturn('', `${ORIGIN}/dashboard`, ORIGIN), true)
  assert.equal(isInAppReturn('', 'https://www.google.com/', ORIGIN), false)
  assert.equal(isInAppReturn('', 'https://evilrazorpay.com/', ORIGIN), false)
  assert.equal(isInAppReturn('', '', ORIGIN), false)
  assert.equal(isInAppReturn('?utm=x', 'not a url', ORIGIN), false)
})

test('shouldShowLogoIntro: no intro on an in-app return, first visit unchanged, force still wins', () => {
  const base = { on: true, webdriver: false, search: '', seenThisSession: false }
  assert.equal(shouldShowLogoIntro(base), true) // real first visit
  assert.equal(shouldShowLogoIntro({ ...base, inAppReturn: false }), true)
  assert.equal(shouldShowLogoIntro({ ...base, search: '?razorpay=connected', inAppReturn: true }), false)
  assert.equal(shouldShowLogoIntro({ ...base, seenThisSession: true }), false)
  assert.equal(shouldShowLogoIntro({ ...base, search: '?intro=force', inAppReturn: true }), true)
})

test('inline cover-script expression agrees with isInAppReturn', () => {
  const cases: Array<[string, string]> = [
    ['?razorpay=connected', ''],
    ['?x=1&razorpay=denied', ''],
    ['', 'https://auth.razorpay.com/x'],
    ['', `${ORIGIN}/dashboard`],
    ['', 'https://www.google.com/'],
    ['', 'https://evilrazorpay.com/'],
    ['', ''],
  ]
  for (const [search, referrer] of cases) {
    const got = vm.runInNewContext(IN_APP_RETURN_INLINE_JS, {
      URL,
      location: { search, origin: ORIGIN },
      document: { referrer },
    })
    assert.equal(got, isInAppReturn(search, referrer, ORIGIN), `${search} | ${referrer}`)
  }
})

test('LogoIntro and the pre-hydration cover both use the in-app-return rule', () => {
  const intro = readFileSync('src/components/brand/LogoIntro.tsx', 'utf8')
  assert.match(intro, /isInAppReturn\(window\.location\.search, document\.referrer, window\.location\.origin\)/)
  assert.match(intro, /inAppReturn,\n\s*\}\)/)
  const layout = readFileSync('src/app/layout.tsx', 'utf8')
  assert.match(layout, /\$\{IN_APP_RETURN_INLINE_JS\}/)
})

console.log(`\n${passed} passed`)
