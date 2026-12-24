// Batch 3 item 3 (24 Dec 2026) - self-test for scripts/run-cron.mjs with a fake
// fetch (no network). Fails on origin/qa: the script does not exist there.
//   npx tsx scripts/run-cron.test.ts
import assert from 'node:assert/strict'
import * as runCron from './run-cron.mjs'

// The script is plain JS; the fake fetch and env are partial on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { main, isProductionUrl, formatCounters, CRON_PATH } = runCron as any

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

type Call = { url: string; init: { headers: Record<string, string> } }
function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = []
  const impl = async (url: string, init: Call['init']) => {
    calls.push({ url, init })
    return { status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }
  }
  return { impl, calls }
}
function capture() {
  const out: string[] = []
  const errs: string[] = []
  return { out, errs, log: (s: string) => out.push(s), err: (s: string) => errs.push(s) }
}

const QA = 'https://qa.aforaudience.com'
const env = { CRON_SECRET: 'test-secret' }

async function run() {

await test('200: calls the cron path with the bearer secret, prints counters, exit 0', async () => {
  const f = fakeFetch(200, { checked: 2, sent: 1, upiReminders: { audience: 0, organisers: 3 } })
  const c = capture()
  const code = await main([QA], { fetchImpl: f.impl, env, log: c.log, err: c.err })
  assert.equal(code, 0)
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].url, `${QA}${CRON_PATH}`)
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer test-secret')
  assert.ok(c.out.some((l) => l.includes('checked: 2')))
  assert.ok(c.out.some((l) => l.includes('upiReminders.organisers: 3')))
})

await test('base URL with a path or trailing slash still hits the cron path on that origin', async () => {
  const f = fakeFetch(200, {})
  const c = capture()
  assert.equal(await main(['--base-url', 'http://localhost:3000/some/page/'], { fetchImpl: f.impl, env, log: c.log, err: c.err }), 0)
  assert.equal(f.calls[0].url, `http://localhost:3000${CRON_PATH}`)
})

for (const status of [401, 500, 404, 302, 204]) {
  await test(`HTTP ${status}: exit 1 and the status is printed`, async () => {
    const f = fakeFetch(status, { error: 'x' })
    const c = capture()
    assert.equal(await main([QA], { fetchImpl: f.impl, env, log: c.log, err: c.err }), 1)
    assert.ok(c.errs.join('\n').includes(`HTTP ${status}`))
  })
}

await test('network error: exit 1', async () => {
  const c = capture()
  const code = await main([QA], { fetchImpl: async () => { throw new Error('ECONNREFUSED') }, env, log: c.log, err: c.err })
  assert.equal(code, 1)
  assert.match(c.errs.join('\n'), /ECONNREFUSED/)
})

await test('production URL refused without --allow-production, no request sent', async () => {
  for (const u of ['https://www.aforaudience.com', 'https://aforaudience.com/', 'https://AFORAUDIENCE.COM', 'https://aforaudience.vercel.app']) {
    const f = fakeFetch(200, {})
    const c = capture()
    assert.equal(await main([u], { fetchImpl: f.impl, env, log: c.log, err: c.err }), 3, u)
    assert.equal(f.calls.length, 0, u)
  }
})

await test('production URL allowed with --allow-production', async () => {
  const f = fakeFetch(200, { sent: 0 })
  const c = capture()
  assert.equal(await main(['https://www.aforaudience.com', '--allow-production'], { fetchImpl: f.impl, env, log: c.log, err: c.err }), 0)
  assert.equal(f.calls.length, 1)
})

await test('QA, previews and localhost are not production', () => {
  assert.equal(isProductionUrl(QA), false)
  assert.equal(isProductionUrl('https://aforaudience-git-qa-x.vercel.app'), false)
  assert.equal(isProductionUrl('http://localhost:3000'), false)
  assert.equal(isProductionUrl('https://aforaudience.com.evil.example'), false)
  assert.equal(isProductionUrl('https://www.aforaudience.com'), true)
})

await test('missing secret, missing URL, bad URL, unknown flag: exit 2, no request', async () => {
  const cases: [string[], Record<string, string>][] = [
    [[QA], {}],
    [[], env],
    [['not a url'], env],
    [['ftp://qa.aforaudience.com'], env],
    [[QA, '--bogus'], env],
  ]
  for (const [argv, e] of cases) {
    const f = fakeFetch(200, {})
    const c = capture()
    assert.equal(await main(argv, { fetchImpl: f.impl, env: e, log: c.log, err: c.err }), 2, argv.join(' '))
    assert.equal(f.calls.length, 0)
  }
})

await test('CRON_BASE_URL from env is used when no argument is given', async () => {
  const f = fakeFetch(200, {})
  const c = capture()
  assert.equal(await main([], { fetchImpl: f.impl, env: { ...env, CRON_BASE_URL: QA }, log: c.log, err: c.err }), 0)
  assert.equal(f.calls[0].url, `${QA}${CRON_PATH}`)
})

await test('formatCounters flattens nested counters', () => {
  assert.deepEqual(formatCounters({ a: 1, b: { c: 2, d: { e: 3 } } }), ['a: 1', 'b.c: 2', 'b.d.e: 3'])
})

console.log(`\n${passed} passed`)
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
