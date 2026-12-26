// Batch 4 A1 item 2 (25 Dec) - a notification opened /login although the
// person was signed in: one failed /api/auth/session request made every
// signed-in page push to /login. The shared guard asks again and only a
// clear "no session" sends to /login. Regression shape: on origin/qa
// src/lib/session-check.ts does not exist, so this fails; on the branch
// it passes.
//
//   npx tsx scripts/session-check.test.ts
import assert from 'node:assert/strict'
import { loginUrlFor, postLoginTarget, readSessionAnswer, recheckSession, safeNext, type SessionFetch } from '../src/lib/session-check'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

type Step = 'throw' | 500 | 'badjson' | object
function fakeFetch(steps: Step[]): { fetch: SessionFetch; calls: () => number } {
  let i = 0
  return {
    calls: () => i,
    fetch: async () => {
      const s = steps[Math.min(i++, steps.length - 1)]
      if (s === 'throw') throw new TypeError('Failed to fetch')
      if (s === 500) return { ok: false, json: async () => ({}) }
      if (s === 'badjson') return { ok: true, json: async () => { throw new SyntaxError('bad') } }
      return { ok: true, json: async () => s }
    },
  }
}
const noSleep = { sleep: async () => {} }
const SESSION = { user: { id: 'u1', role: 'ADMIN' }, expires: '2027-01-01' }

async function main() {
  await test('fail, fail, ok -> signed-in (3 tries, no /login)', async () => {
    const f = fakeFetch(['throw', 'throw', SESSION])
    assert.equal(await recheckSession(f.fetch, noSleep), 'signed-in')
    assert.equal(f.calls(), 3)
  })

  await test('a 500 and an unreadable body are "no answer", not signed out', async () => {
    const f = fakeFetch([500, 'badjson', SESSION])
    assert.equal(await recheckSession(f.fetch, noSleep), 'signed-in')
  })

  await test('real sign-out: {} on the first try -> signed-out at once', async () => {
    const f = fakeFetch([{}])
    assert.equal(await recheckSession(f.fetch, noSleep), 'signed-out')
    assert.equal(f.calls(), 1)
  })

  await test('fail then {} -> signed-out', async () => {
    assert.equal(await recheckSession(fakeFetch(['throw', {}]).fetch, noSleep), 'signed-out')
  })

  await test('suspended / invalidated -> invalid (SessionGuard signs out, no loop)', async () => {
    assert.equal(await recheckSession(fakeFetch([{ ...SESSION, error: 'AccountSuspended' }]).fetch, noSleep), 'invalid')
    assert.equal(await recheckSession(fakeFetch([{ ...SESSION, error: 'SessionInvalidated' }]).fetch, noSleep), 'invalid')
  })

  await test('every try fails -> offline (stay on the page), exactly 3 tries', async () => {
    const f = fakeFetch(['throw'])
    assert.equal(await recheckSession(f.fetch, noSleep), 'offline')
    assert.equal(f.calls(), 3)
  })

  await test('waits between tries are short and in order', async () => {
    const waited: number[] = []
    await recheckSession(fakeFetch(['throw']).fetch, { sleep: async (ms) => void waited.push(ms) })
    assert.deepEqual(waited, [500, 1500])
  })

  await test('readSessionAnswer: unknown shapes are no answer', () => {
    assert.equal(readSessionAnswer(true, null), null)
    assert.equal(readSessionAnswer(true, { message: 'x' }), null)
    assert.equal(readSessionAnswer(false, SESSION), null)
  })

  await test('safeNext: own-site paths only', () => {
    assert.equal(safeNext('/dashboard/admin/feedback#event-notes'), '/dashboard/admin/feedback#event-notes')
    assert.equal(safeNext('/profile?role=ARTIST'), '/profile?role=ARTIST')
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '', null, undefined, '/a\nb', '/login', '/login?next=/x', '/login/'])
      assert.equal(safeNext(bad as string), null, String(bad))
  })

  await test('loginUrlFor: current address as next', () => {
    assert.equal(loginUrlFor('/dashboard/admin/feedback#event-notes'), '/login?next=%2Fdashboard%2Fadmin%2Ffeedback%23event-notes')
    assert.equal(loginUrlFor('/'), '/login')
    assert.equal(loginUrlFor('//evil.com'), '/login')
    assert.equal(loginUrlFor('/login?idle=1'), '/login')
    assert.equal(loginUrlFor('/profile', { idle: '1' }), '/login?idle=1&next=%2Fprofile')
  })

  await test('postLoginTarget: next, then callbackUrl, then role, then home', () => {
    const p = (q: string) => postLoginTarget(new URLSearchParams(q))
    assert.equal(p('next=%2Fdashboard%2Fadmin%2Ffeedback%23event-notes'), '/dashboard/admin/feedback#event-notes')
    assert.equal(p('callbackUrl=/my-feedback'), '/my-feedback')
    assert.equal(p('role=ARTIST'), '/profile?role=ARTIST')
    assert.equal(p('next=//evil.com&role=ARTIST'), '/profile?role=ARTIST')
    assert.equal(p('next=https://evil.com'), '/')
    assert.equal(p(''), '/')
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
