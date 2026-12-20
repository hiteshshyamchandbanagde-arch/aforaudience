// e2e orchestrator (20 Dec 2026) - self-tests for the pure decision logic in
// e2e/helpers/orchestrator-core.ts: heal vs block, the one block message
// (check, rows capped at 5, specs, fix), spec selection and the summary
// line. Regression shape: on origin/qa the module does not exist, so this
// fails; on test/e2e-orchestrator it passes. No network, no database.
//
//   npx tsx scripts/e2e-orchestrator.test.ts
import assert from 'node:assert/strict'
import {
  MAX_ROWS,
  blockMessage,
  decide,
  healWarning,
  isRelevant,
  runChecks,
  selectedSpecs,
  summaryLine,
  toResult,
  type Check,
} from '../e2e/helpers/orchestrator-core'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const mumbaiEmpty: Check<null> = {
  id: 'mumbai-no-events',
  kind: 'block',
  specs: ['e2e/zero-events-copy.spec.ts'],
  expects: 'no published events in Mumbai',
  fix: 'Remove or move these events, or change the spec.',
  run: async () => ({ rows: [] }),
}

const row = (i: number) => ({ id: `ev${i}`, name: `Radhe Open Mic ${i}`, owner: 'Radhe Mausami  Organisation' })

async function main() {
  await test('heal: nothing fixed is pass, something fixed is healed, never blocked', () => {
    assert.equal(decide('heal', {}), 'pass')
    assert.equal(decide('heal', { fixed: [] }), 'pass')
    assert.equal(decide('heal', { fixed: ["Atul's city Pune -> Jaipur"] }), 'healed')
    assert.equal(decide('heal', { fixed: ['x'], rows: [row(1)], failed: true }), 'healed')
  })

  await test('block: rows, failed or a ready-made message block; none of them passes', () => {
    assert.equal(decide('block', {}), 'pass')
    assert.equal(decide('block', { rows: [] }), 'pass')
    assert.equal(decide('block', { message: null }), 'pass')
    assert.equal(decide('block', { rows: [row(1)] }), 'blocked')
    assert.equal(decide('block', { failed: true }), 'blocked')
    assert.equal(decide('block', { message: 'QA pre-flight: ...' }), 'blocked')
  })

  await test('skipped wins over everything (no QA database here)', () => {
    assert.equal(decide('block', { rows: [row(1)], skipped: 'no E2E_DATABASE_URL' }), 'skipped')
    assert.equal(decide('heal', { fixed: ['x'], skipped: 'no E2E_DATABASE_URL' }), 'skipped')
  })

  await test('block message (the 20 Dec case): check, rows with id + name + owner, specs, fix', () => {
    const r = toResult(mumbaiEmpty, { rows: [row(1), row(2)] }, 12)
    assert.equal(
      blockMessage(mumbaiEmpty, r),
      'QA shared-data check "mumbai-no-events" failed: expected no published events in Mumbai. ' +
        'Offending rows: #ev1 "Radhe Open Mic 1" (Radhe Mausami  Organisation); #ev2 "Radhe Open Mic 2" (Radhe Mausami  Organisation). ' +
        'Specs that depend on it: e2e/zero-events-copy.spec.ts. Fix: Remove or move these events, or change the spec.'
    )
  })

  await test('rows are capped at 5, with "+N more", and the full count is kept', () => {
    const r = toResult(mumbaiEmpty, { rows: [1, 2, 3, 4, 5, 6, 7].map(row) }, 0)
    assert.equal(MAX_ROWS, 5)
    assert.equal(r.rows.length, 5)
    assert.equal(r.rowCount, 7)
    const msg = blockMessage(mumbaiEmpty, r)
    assert.match(msg, /#ev5 "Radhe Open Mic 5" \(Radhe Mausami {2}Organisation\) \+2 more\./)
    assert.doesNotMatch(msg, /#ev6/)
  })

  await test('a row without an owner has no empty brackets; no rows means no "Offending rows"', () => {
    const r = toResult(mumbaiEmpty, { rows: [{ id: 'v1', name: 'Bandra Basement Stage' }] }, 0)
    assert.match(blockMessage(mumbaiEmpty, r), /#v1 "Bandra Basement Stage"\. Specs/)
    const f = toResult({ ...mumbaiEmpty, fix: undefined }, { failed: true }, 0)
    const msg = blockMessage({ ...mumbaiEmpty, fix: undefined }, f)
    assert.doesNotMatch(msg, /Offending rows/)
    assert.match(msg, /Fix: Remove or move these rows on QA, or change the spec so it owns its data \(docs\/testing-rules\.md T8\)\.$/)
  })

  await test('a ready-made pre-flight message is kept word for word; "*" reads "the whole suite"', () => {
    const wave: Check<null> = { id: 'launch-waves-open', kind: 'block', specs: ['*'], expects: 'W1-W3 open', run: async () => ({}) }
    const msg = 'QA pre-flight: launch wave W1 (waveDiscoveryOpen) is OFF on QA.'
    assert.equal(blockMessage(wave, toResult(wave, { message: msg }, 0)), msg)
    assert.match(blockMessage(wave, toResult(wave, { failed: true }, 0)), /Specs that depend on it: the whole suite\./)
  })

  await test('heal warning names what was fixed', () => {
    const heal: Check<null> = { id: 'persona-cities', kind: 'heal', specs: ['*'], expects: 'personas in their cities', run: async () => ({}) }
    assert.equal(
      healWarning(toResult(heal, { fixed: ["Atul's saved city was Pune; put back to Jaipur."] }, 0)),
      "persona-cities put back data e2e owns: Atul's saved city was Pune; put back to Jaipur."
    )
  })

  await test('selectedSpecs: spec files on the command line, null for the whole suite or a shard', () => {
    assert.equal(selectedSpecs(['node', 'playwright', 'test']), null)
    assert.equal(selectedSpecs(['test', '--shard=2/6', '--project=chromium-desktop']), null)
    assert.deepEqual(selectedSpecs(['test', 'e2e/zero-events-copy.spec.ts', 'venue-past-requests-icons.spec.ts:40', 'plurals.spec']), [
      'zero-events-copy.spec.ts',
      'venue-past-requests-icons.spec.ts',
      'plurals.spec.ts',
    ])
  })

  await test('isRelevant: a block check runs only for its specs; heal and "*" always run', () => {
    assert.equal(isRelevant(mumbaiEmpty, null), true)
    assert.equal(isRelevant(mumbaiEmpty, ['zero-events-copy.spec.ts']), true)
    assert.equal(isRelevant(mumbaiEmpty, ['plurals.spec.ts']), false)
    assert.equal(isRelevant({ ...mumbaiEmpty, kind: 'heal' }, ['plurals.spec.ts']), true)
    assert.equal(isRelevant({ ...mumbaiEmpty, specs: ['*'] }, ['plurals.spec.ts']), true)
  })

  await test('runChecks: runs every relevant check, joins every block message, times each check', async () => {
    let t = 0
    const now = () => (t += 5)
    const ran: string[] = []
    const mk = (id: string, kind: 'heal' | 'block', out: object, specs = ['*']): Check<null> => ({
      id, kind, specs, expects: `${id} holds`, run: async () => { ran.push(id); return out },
    })
    const { results, blocked } = await runChecks(
      [
        mk('a', 'block', { rows: [row(1)] }),
        mk('b', 'heal', { fixed: ['x'] }),
        mk('c', 'block', { failed: true }),
        mk('d', 'block', { rows: [row(2)] }, ['e2e/other.spec.ts']),
        mk('e', 'block', {}),
      ],
      null,
      { selected: ['zero-events-copy.spec.ts'], now }
    )
    assert.deepEqual(ran, ['a', 'b', 'c', 'e'])
    assert.deepEqual(results.map((r) => r.status), ['blocked', 'healed', 'blocked', 'pass'])
    assert.ok(results.every((r) => r.durationMs === 5))
    assert.equal(blocked!.split('\n').length, 2)
    assert.match(blocked!, /^QA shared-data check "a" failed/)
    assert.match(blocked!.split('\n')[1], /^QA shared-data check "c" failed/)
    assert.equal(
      summaryLine(results),
      '[e2e orchestrator] 4 checks in 20 ms: 1 pass, 1 healed, 2 blocked, 0 skipped (blocked: a, c)'
    )
  })

  await test('runChecks: nothing blocked gives null', async () => {
    const { blocked } = await runChecks([mumbaiEmpty], null)
    assert.equal(blocked, null)
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
