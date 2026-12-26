// Batch 4 A1 item 2 (25 Dec) - about 40 signed-in pages each did
// `router.push('/login')` the moment useSession said "unauthenticated",
// so ONE failed session request (phone just unlocked) sent a signed-in
// person to /login. They now call the shared guard (src/lib/sign-in-guard.ts),
// which asks again first. This keeps it that way: no page or component
// sends to /login through the router by itself. Regression shape: on
// origin/qa ~44 files do, so this fails; on the branch it passes.
//
//   npx tsx scripts/no-login-push.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// After a successful password reset the person is sent to sign in: a
// user action, not a session guard.
const ALLOWED = new Set(['src/app/(auth)/reset-password/page.tsx'])
const PUSH_TO_LOGIN = /router\.(push|replace)\(\s*['"`]\/login/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(p)
  }
  return out
}

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const files = [...walk('src/app'), ...walk('src/components')]

test('no page pushes to /login by itself', () => {
  const offenders = files.filter((f) => !ALLOWED.has(f) && PUSH_TO_LOGIN.test(readFileSync(f, 'utf8')))
  assert.deepEqual(offenders, [], `use guardSignIn(router) from @/lib/sign-in-guard instead:\n${offenders.join('\n')}`)
})

test('pages that watch for "unauthenticated" and navigate use the guard', () => {
  const missing = files.filter((f) => {
    const s = readFileSync(f, 'utf8')
    return /status === ['"]unauthenticated['"]\)\s*(\{\s*)?router\./.test(s)
  })
  assert.deepEqual(missing, [], missing.join('\n'))
})

test('the guard is used widely (the ~40 signed-in pages)', () => {
  const users = files.filter((f) => readFileSync(f, 'utf8').includes('guardSignIn('))
  assert.ok(users.length >= 40, `only ${users.length} files call guardSignIn`)
})

console.log(`\n${passed} passed`)
