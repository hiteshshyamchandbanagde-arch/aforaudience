// Batch 4 A1 item 3 (25 Dec) - an admin lost notifications after 30 idle
// minutes: the idle sign-out deleted this device's push registration
// (reproduced 25 Dec: registered 19:54, app reopened ~20:00 and signed out
// for inactivity, registration gone at 20:03). Now the idle sign-out keeps
// it; a manual, suspended or invalidated sign-out still removes it.
// Regression shape: on origin/qa src/lib/sign-out-flow.ts does not exist
// and IdleTimeoutGuard signs out like a manual sign-out, so this fails; on
// the branch it passes.
//
//   npx tsx scripts/sign-out-flow.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { idleSignOutUrl, keepsPushRegistration, performSignOut, type SignOutKind } from '../src/lib/sign-out-flow'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

/** A fake device: one push registration on the server, a session, a log. */
function device() {
  const log: string[] = []
  const state = { registered: true, signedIn: true, at: '' }
  const deps = {
    clearOfflineTickets: () => void log.push('tickets'),
    releasePushSubscription: async () => {
      // The DELETE needs the session (only the owner may release).
      assert.ok(state.signedIn, 'release must happen before the session ends')
      state.registered = false
      log.push('release')
    },
    clearSwRuntimeCache: async () => void log.push('cache'),
    clearLocationCookie: async () => void log.push('city'),
    signOut: async () => {
      state.signedIn = false
      log.push('signOut')
    },
    navigate: (url: string) => {
      state.at = url
      log.push('navigate')
    },
  }
  return { deps, state, log }
}

async function main() {
  for (const kind of ['manual', 'suspended', 'invalidated'] as SignOutKind[]) {
    await test(`${kind} sign-out removes this device's registration, before the session ends`, async () => {
      const d = device()
      await performSignOut(d.deps, '/login', kind)
      assert.equal(d.state.registered, false)
      assert.equal(d.state.signedIn, false)
      assert.ok(d.log.indexOf('release') < d.log.indexOf('signOut'))
    })
  }

  await test('no kind given = manual (Sign out buttons): registration removed', async () => {
    const d = device()
    await performSignOut(d.deps, '/')
    assert.equal(d.state.registered, false)
  })

  await test('idle sign-out keeps the registration; everything else still happens', async () => {
    const d = device()
    await performSignOut(d.deps, '/login?idle=1', 'idle')
    assert.equal(d.state.registered, true)
    assert.equal(d.state.signedIn, false)
    assert.deepEqual(d.log.filter((x) => x !== 'release').sort(), ['cache', 'city', 'navigate', 'signOut', 'tickets'])
    assert.equal(d.state.at, '/login?idle=1')
  })

  await test('offline: the city cookie fails, the sign-out still happens', async () => {
    const d = device()
    d.deps.clearLocationCookie = async () => {
      throw new TypeError('Failed to fetch')
    }
    await performSignOut(d.deps, '/', 'manual')
    assert.equal(d.state.signedIn, false)
  })

  await test('keepsPushRegistration: only idle', () => {
    assert.equal(keepsPushRegistration('idle'), true)
    for (const k of ['manual', 'suspended', 'invalidated'] as SignOutKind[]) assert.equal(keepsPushRegistration(k), false)
  })

  await test('the 25 Dec case: hours in the background, app comes back, idle timer fires -> signed out, registration kept, back to the page after sign-in', async () => {
    // IdleTimeoutGuard's setTimeout is frozen in the background and fires
    // as soon as the app is on screen again. That fire is an idle sign-out.
    const d = device()
    const pageBefore = '/dashboard/admin/feedback#event-notes'
    let pending: (() => Promise<unknown>) | null = null
    const setTimer = (fn: () => Promise<unknown>) => {
      pending = fn
    }
    setTimer(() => performSignOut(d.deps, idleSignOutUrl(pageBefore), 'idle'))
    // ... hours later, visibilitychange -> visible, the frozen timer runs:
    assert.ok(pending)
    await (pending as () => Promise<unknown>)()
    assert.equal(d.state.signedIn, false)
    assert.equal(d.state.registered, true, 'the push registration must survive an idle sign-out')
    assert.equal(d.state.at, '/login?idle=1&next=%2Fdashboard%2Fadmin%2Ffeedback%23event-notes')
  })

  await test('wiring: IdleTimeoutGuard signs out as idle; SessionGuard as suspended / invalidated; buttons as manual', () => {
    const idle = readFileSync('src/components/IdleTimeoutGuard.tsx', 'utf8')
    assert.match(idle, /signOutAndClearCache\([^;]*'idle'\)/)
    assert.match(idle, /idleSignOutUrl\(/)
    const guard = readFileSync('src/components/SessionGuard.tsx', 'utf8')
    assert.match(guard, /"invalidated"\)/)
    assert.match(guard, /"suspended"\)/)
    for (const f of ['src/components/SiteNav.tsx', 'src/components/HomeHeader.tsx', 'src/components/mobile/MobileTopBar.tsx', 'src/app/profile/page.tsx']) {
      const s = readFileSync(f, 'utf8')
      assert.doesNotMatch(s, /signOutAndClearCache\([^)]*\}\s*,\s*['"]idle['"]/, f)
    }
    const swCache = readFileSync('src/lib/sw-cache.ts', 'utf8')
    assert.match(swCache, /performSignOut\(/)
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
