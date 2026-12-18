// BUG-2612-012 - self-tests for src/lib/latest-request.ts (the artist
// Browse Events stale-response guard). Run with tsx:
//
//   npx tsx scripts/latest-request.test.ts
import assert from 'node:assert/strict'
import { createLatestRequest, mayAutoApplyCity } from '../src/lib/latest-request'

let passed = 0
function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve(fn()).then(() => {
    passed++
    console.log(`ok - ${name}`)
  })
}

async function main() {
  await test('a single request is the latest', () => {
    const g = createLatestRequest()
    const a = g.start()
    assert.equal(g.isLatest(a), true)
  })

  await test('a newer request makes the older one stale', () => {
    const g = createLatestRequest()
    const first = g.start()
    const retry = g.start()
    assert.equal(g.isLatest(first), false)
    assert.equal(g.isLatest(retry), true)
  })

  await test('ids are distinct and increasing', () => {
    const g = createLatestRequest()
    const ids = [g.start(), g.start(), g.start()]
    assert.deepEqual(ids, [1, 2, 3])
  })

  await test('cancel() makes every outstanding id stale', () => {
    const g = createLatestRequest()
    const a = g.start()
    g.cancel()
    assert.equal(g.isLatest(a), false)
    assert.equal(g.isLatest(g.start()), true, 'a request after cancel is live again')
  })

  await test('two guards are independent', () => {
    const g1 = createLatestRequest()
    const g2 = createLatestRequest()
    const a = g1.start()
    g2.start()
    g2.start()
    assert.equal(g1.isLatest(a), true)
  })

  // The race: Retry's load (All Cities) starts, then the late auto-apply's
  // load (one city) starts; the Retry response answers last and must be
  // dropped, whichever order the responses come back in.
  await test('responses answering out of order: only the newest request writes', async () => {
    const g = createLatestRequest()
    let shown: string | null = null
    const load = (label: string, delayMs: number) => {
      const id = g.start()
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          if (g.isLatest(id)) shown = label
          resolve()
        }, delayMs),
      )
    }
    const retry = load('All Cities (Retry)', 30)
    const city = load('Jaipur (auto-apply)', 5)
    await Promise.all([retry, city])
    assert.equal(shown, 'Jaipur (auto-apply)')
  })

  await test('auto-apply: allowed only for a known city while the filter is untouched', () => {
    const base = { userPicked: false, current: 'All Cities', initial: 'All Cities', options: ['Jaipur', 'Pune'] }
    assert.equal(mayAutoApplyCity({ ...base, candidate: 'Pune' }), true)
    assert.equal(mayAutoApplyCity({ ...base, candidate: 'Atlantis' }), false, 'unknown city')
    assert.equal(mayAutoApplyCity({ ...base, candidate: null }), false, 'no saved city')
    assert.equal(mayAutoApplyCity({ ...base, candidate: '' }), false, 'empty city')
    assert.equal(mayAutoApplyCity({ ...base, userPicked: true, candidate: 'Pune' }), false, 'the artist already picked')
    assert.equal(mayAutoApplyCity({ ...base, current: 'Jaipur', candidate: 'Pune' }), false, 'filter already moved')
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
