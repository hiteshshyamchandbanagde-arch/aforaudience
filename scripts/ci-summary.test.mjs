// Self-tests for e2e/ci-summary.mjs's ticket lines (docs/testing-rules.md
// T5: a ticket closes when its tests pass). Runs the script on small
// Playwright JSON reports and reads the annotations it prints:
//
//   node scripts/ci-summary.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = mkdtempSync(path.join(tmpdir(), 'ci-summary-'))
let passed = 0
function test(name, fn) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

function summary(report) {
  const file = path.join(dir, `r${passed}.json`)
  writeFileSync(file, JSON.stringify(report))
  const env = { ...process.env, GITHUB_STEP_SUMMARY: '' }
  return execFileSync('node', ['e2e/ci-summary.mjs', file], { encoding: 'utf8', env }).trim().split('\n')
}

const spec = (title, ...statuses) => ({ title, tests: statuses.map((status) => ({ status })) })

test('a ticket passes only when every test carrying it passed', () => {
  const out = summary({
    stats: { expected: 3, unexpected: 1 },
    suites: [
      { title: 'a.spec.ts', specs: [spec('[BUG-2609-077] at 390', 'expected'), spec('[BUG-2609-077] at 1440', 'unexpected')] },
      { title: 'b.spec.ts', specs: [spec('[GEN-2609-013] [BUG-2609-082] two ids', 'expected', 'expected')] },
    ],
  })
  assert.ok(out.includes('::notice title=e2e::TICKETS PASSED: BUG-2609-082, GEN-2609-013'), out.join('\n'))
  assert.ok(out.includes('::error title=e2e::TICKETS FAILED: BUG-2609-077'), out.join('\n'))
})

test('ids on a describe block count for the tests inside it; flaky counts as passed', () => {
  const out = summary({
    stats: { expected: 1, flaky: 1 },
    suites: [{ title: 'c.spec.ts', specs: [], suites: [{ title: '[BUG-2609-071] dates', specs: [spec('day-first', 'expected'), spec('India time', 'flaky')] }] }],
  })
  assert.ok(out.includes('::notice title=e2e::TICKETS PASSED: BUG-2609-071'), out.join('\n'))
  assert.ok(out.includes('::notice title=e2e::TICKETS FAILED: none'), out.join('\n'))
})

test('a ticket whose tests were all skipped is neither passed nor failed', () => {
  const out = summary({ stats: { skipped: 1 }, suites: [{ title: 'd.spec.ts', specs: [spec('[FEAT-2608-047] tour', 'skipped')] }] })
  assert.ok(out.includes('::notice title=e2e::TICKETS PASSED: none'), out.join('\n'))
  assert.ok(out.includes('::notice title=e2e::TICKETS NOT RUN (skipped or left out): FEAT-2608-047'), out.join('\n'))
})

test('unbracketed ids and titles without ids add no ticket lines', () => {
  const out = summary({ stats: { expected: 1 }, suites: [{ title: 'e.spec.ts', specs: [spec('BUG-2609-077 no brackets', 'expected')] }] })
  assert.equal(out.length, 1, out.join('\n'))
  assert.match(out[0], /1 passed, 0 failed/)
})

test('CI shards: several reports add up, and a missing shard file is an error', () => {
  const env = { ...process.env, GITHUB_STEP_SUMMARY: '' }
  const a = path.join(dir, 'shard-1.json')
  const b = path.join(dir, 'shard-2.json')
  writeFileSync(a, JSON.stringify({ stats: { expected: 3, duration: 60000 }, suites: [{ title: 'a.spec.ts', specs: [spec('[BUG-2610-001] offline', 'expected')] }] }))
  writeFileSync(b, JSON.stringify({ stats: { expected: 2, unexpected: 1, duration: 30000 }, suites: [{ title: 'b.spec.ts', specs: [spec('[BUG-2610-020] zero events', 'unexpected')] }] }))
  const out = execFileSync('node', ['e2e/ci-summary.mjs', a, b, path.join(dir, 'shard-3.json')], { encoding: 'utf8', env }).trim().split('\n')
  assert.ok(out.some((l) => l.startsWith('::error') && l.includes('shard-3.json was written')), out.join('\n'))
  assert.ok(out.includes('::error title=e2e::5 passed, 1 failed, 0 flaky, 0 skipped in 1m 30s'), out.join('\n'))
  assert.ok(out.includes('::notice title=e2e::TICKETS PASSED: BUG-2610-001'), out.join('\n'))
  assert.ok(out.includes('::error title=e2e::TICKETS FAILED: BUG-2610-020'), out.join('\n'))
})

// Failure classes (20 Dec 2026, e2e orchestrator). Regression: on origin/qa
// there is no FAILURE CLASSES line, so these fail.
const failing = (title, message, file) => ({ title, file, tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message } }] }] })

test('failure classes: precondition, product, infra and flaky in one extra line', () => {
  const out = summary({
    stats: { expected: 1, unexpected: 4, flaky: 1 },
    suites: [
      { title: 'zero-events-copy.spec.ts', specs: [failing('[BUG-2610-020] guest', 'Error: QA has no events in Mumbai\n\nexpect(received).toHaveLength(expected)', 'zero-events-copy.spec.ts')] },
      { title: 'unfinished-checkout.spec.ts', specs: [failing('atul', 'Error: Atul holds confirmed Jaipur tickets in QA\n\nexpect(received).toBeGreaterThan(expected)', 'unfinished-checkout.spec.ts')] },
      { title: 'venue-past-requests-icons.spec.ts', specs: [failing('[BUG-2610-025] row', 'Error: expect(locator).toHaveScreenshot(expected)\n\n  1254 pixels (ratio 0.02 of all image pixels) are different.', 'venue-past-requests-icons.spec.ts')] },
      { title: 'events-load.spec.ts', specs: [failing('load', 'Error: page.goto: net::ERR_CONNECTION_RESET at https://preview/events/', 'events-load.spec.ts')] },
      { title: 'plurals.spec.ts', specs: [spec('[BUG-2609-082] one', 'flaky'), spec('two', 'expected')] },
    ],
  })
  assert.ok(
    out.includes('::error title=e2e::FAILURE CLASSES: PRECONDITION 2 (zero-events-copy.spec.ts, unfinished-checkout.spec.ts), PRODUCT 1 (venue-past-requests-icons.spec.ts), INFRA 1 (events-load.spec.ts), FLAKY 1 (plurals.spec.ts)'),
    out.join('\n')
  )
  // Existing lines unchanged.
  assert.ok(out.includes('::error title=e2e::1 passed, 4 failed, 1 flaky, 0 skipped in 0m 00s'), out.join('\n'))
})

test('failure classes: a test timeout and a 5xx are INFRA; a timed-out expect is PRODUCT', () => {
  const out = summary({
    stats: { unexpected: 3 },
    suites: [
      { title: 'a.spec.ts', specs: [failing('t', 'Test timeout of 30000ms exceeded.', 'a.spec.ts')] },
      { title: 'b.spec.ts', specs: [failing('t', 'Error: /api/events answered HTTP 503 Service Unavailable', 'b.spec.ts')] },
      { title: 'c.spec.ts', specs: [failing('t', 'Error: Timed out 5000ms waiting for expect(locator).toBeVisible()', 'c.spec.ts')] },
    ],
  })
  assert.ok(out.includes('::error title=e2e::FAILURE CLASSES: PRECONDITION 0, PRODUCT 1 (c.spec.ts), INFRA 2 (a.spec.ts, b.spec.ts), FLAKY 0'), out.join('\n'))
})

test('failure classes: only flaky is a warning; an orchestrator block in global setup is PRECONDITION', () => {
  const flakyOnly = summary({ stats: { expected: 1, flaky: 1 }, suites: [{ title: 'p.spec.ts', specs: [spec('x', 'flaky')] }] })
  assert.ok(flakyOnly.includes('::warning title=e2e::FAILURE CLASSES: PRECONDITION 0, PRODUCT 0, INFRA 0, FLAKY 1 (p.spec.ts)'), flakyOnly.join('\n'))
  const blocked = summary({ stats: {}, errors: [{ message: 'Error: QA shared-data check "venue-cities" failed: expected an approved venue in Mumbai.' }], suites: [] })
  assert.ok(blocked[0].startsWith('::error title=e2e::no tests ran - Error: QA shared-data check "venue-cities"'), blocked.join('\n'))
  assert.ok(blocked.includes('::error title=e2e::FAILURE CLASSES: PRECONDITION 1 (global-setup), PRODUCT 0, INFRA 0, FLAKY 0'), blocked.join('\n'))
})

test('failure classes: an all-green run adds no line', () => {
  const out = summary({ stats: { expected: 2 }, suites: [{ title: 'g.spec.ts', specs: [spec('x', 'expected', 'expected')] }] })
  assert.ok(!out.some((l) => l.includes('FAILURE CLASSES')), out.join('\n'))
})

console.log(`\n${passed} passed`)
