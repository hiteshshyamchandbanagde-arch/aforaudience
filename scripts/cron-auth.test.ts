// Batch 1 item 3 (24 Dec 2026) - self-tests for src/lib/cron-auth.ts.
// Regression shape: on origin/qa the helper does not exist and
// /api/cron/post-show-rating-prompts let everyone in while CRON_SECRET was
// unset, so this fails there.
//   npx tsx scripts/cron-auth.test.ts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { isCronAuthorized, isLocalDevelopment } from '../src/lib/cron-auth'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const prod = { NODE_ENV: 'production', VERCEL: '1' }
const SECRET = 's3cret-value'

test('secret missing on Vercel (QA, production, preview): refused, with or without a header', () => {
  assert.equal(isCronAuthorized(null, prod), false)
  assert.equal(isCronAuthorized('Bearer anything', prod), false)
  assert.equal(isCronAuthorized('Bearer ', prod), false)
  assert.equal(isCronAuthorized(null, { ...prod, CRON_SECRET: '' }), false)
})

test('secret missing in a production build off Vercel (next start): refused', () => {
  assert.equal(isCronAuthorized(null, { NODE_ENV: 'production' }), false)
  assert.equal(isCronAuthorized(null, {}), false)
})

test('secret missing in local development: allowed', () => {
  assert.equal(isLocalDevelopment({ NODE_ENV: 'development' }), true)
  assert.equal(isCronAuthorized(null, { NODE_ENV: 'development' }), true)
  // "development" on Vercel is not local
  assert.equal(isCronAuthorized(null, { NODE_ENV: 'development', VERCEL: '1' }), false)
})

test('secret set: only the exact Bearer header gets in', () => {
  const env = { ...prod, CRON_SECRET: SECRET }
  assert.equal(isCronAuthorized(`Bearer ${SECRET}`, env), true)
  assert.equal(isCronAuthorized(null, env), false)
  assert.equal(isCronAuthorized('', env), false)
  assert.equal(isCronAuthorized(SECRET, env), false)
  assert.equal(isCronAuthorized(`Bearer ${SECRET}x`, env), false)
  assert.equal(isCronAuthorized(`Bearer ${SECRET.slice(0, -1)}`, env), false)
  assert.equal(isCronAuthorized(`bearer ${SECRET}`, env), false)
})

test('secret set in local development: still checked', () => {
  const env = { NODE_ENV: 'development', CRON_SECRET: SECRET }
  assert.equal(isCronAuthorized(null, env), false)
  assert.equal(isCronAuthorized(`Bearer ${SECRET}`, env), true)
})

test('every /api/cron route uses the shared check, none reads CRON_SECRET itself', () => {
  const dir = 'src/app/api/cron'
  const routes = readdirSync(dir).map((d) => join(dir, d, 'route.ts')).filter((f) => existsSync(f))
  assert.ok(routes.length > 0)
  for (const f of routes) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /isCronAuthorized\(req\.headers\.get\('authorization'\)\)/, f)
    assert.ok(!src.includes('process.env.CRON_SECRET'), `${f} reads CRON_SECRET itself`)
  }
})

console.log(`\n${passed} passed`)
