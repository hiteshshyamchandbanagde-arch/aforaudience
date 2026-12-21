// BUG-2612-045 - sign-out in the installed PWA left a Chrome tab signed in
// and /register rendered with a SIGN OUT header. Regression shape: on
// origin/qa src/lib/auth-no-store.ts does not exist, the service worker
// caches every navigation (incl. /profile) and sign-out lets next-auth's
// client redirect, so this fails; on the branch it passes.
//
//   npx tsx scripts/auth-no-store.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { NO_STORE_PREFIXES, isNoStorePath, noStoreHeaderSources } from '../src/lib/auth-no-store'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('signed-in pages and the session endpoint are no-store', () => {
  for (const p of ['/profile', '/profile/', '/register/', '/login/', '/api/auth/session', '/api/auth/session/', '/dashboard/admin/settings/'])
    assert.equal(isNoStorePath(p), true, p)
})

test('public pages and the offline tickets shell are not', () => {
  for (const p of ['/', '/events/', '/tickets/', '/profiles/x', '/registered', '/api/events/']) assert.equal(isNoStorePath(p), false, p)
})

test('header sources cover the bare path and everything under it', () => {
  const s = noStoreHeaderSources()
  assert.ok(s.includes('/profile') && s.includes('/profile/:path*'))
  assert.ok(s.includes('/api/auth/:path*'))
  assert.ok(readFileSync('next.config.ts', 'utf8').includes('noStoreHeaderSources()'))
})

// Pull the SW's list + predicate out of public/sw.js and run them.
const sw = readFileSync('public/sw.js', 'utf8')
const listSrc = sw.match(/const NO_STORE_PREFIXES = \[[^\]]*\];/)?.[0]
const fnSrc = sw.match(/function isNoStorePath\(pathname\) \{[\s\S]*?\n\}/)?.[0]

test('service worker has the same no-store list as the app', () => {
  assert.ok(listSrc && fnSrc, 'public/sw.js must define NO_STORE_PREFIXES and isNoStorePath')
  const ctx: Record<string, unknown> = {}
  vm.runInNewContext(`${listSrc}\n${fnSrc}\nthis.list = NO_STORE_PREFIXES; this.fn = isNoStorePath;`, ctx)
  assert.deepEqual([...(ctx.list as string[])], [...NO_STORE_PREFIXES])
  const fn = ctx.fn as (p: string) => boolean
  for (const p of ['/profile/', '/register/', '/tickets/', '/', '/api/auth/session']) assert.equal(fn(p), isNoStorePath(p), p)
})

test('service worker serves no-store navigations network-only, before the caching branch', () => {
  const noStore = sw.indexOf("request.mode === 'navigate' && isNoStorePath(url.pathname)")
  const cached = sw.indexOf('event.respondWith(networkFirstWithOfflineFallback(request))')
  assert.ok(noStore > 0 && noStore < cached)
  const fn = sw.match(/async function networkOnlyWithOfflinePage[\s\S]*?\n\}/)?.[0] ?? ''
  assert.ok(fn && !/cache\.put|caches\.open\(RUNTIME\)/.test(fn), 'network-only must not touch the runtime cache')
})

test('sign-out ends the server session without the client redirect, then hard-navigates', () => {
  const src = readFileSync('src/lib/sw-cache.ts', 'utf8')
  assert.match(src, /signOut\(\{ \.\.\.options, redirect: false \}\)/)
  assert.match(src, /window\.location\.replace\(/)
})

test('/register redirects a signed-in visitor', () => {
  const src = readFileSync('src/app/(auth)/register/page.tsx', 'utf8')
  assert.match(src, /getServerSession\(authOptions\)/)
  assert.match(src, /if \(session\?\.user\) redirect\(/)
})

console.log(`\n${passed} passed`)
