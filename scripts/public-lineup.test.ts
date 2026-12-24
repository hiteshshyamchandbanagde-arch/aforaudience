// B9 (23 Dec 2026) - self-tests for src/lib/public-lineup.ts. Regression
// shape: on origin/qa the module does not exist (Hrithik cancelled every
// slot on Radhe Open Mic yet the home card showed him twice), so this fails.
//   npx tsx scripts/public-lineup.test.ts
import assert from 'node:assert/strict'
import { isPublicLineupRow, publicLineup, PUBLIC_LINEUP_WHERE } from '../src/lib/public-lineup'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const row = (id: string, artistId: string, slot: number, extra: Record<string, unknown> = {}) => ({ id, artistId, artist: { id: artistId }, slot, compensationType: 'FREE', ...extra })

test('cancelled rows are never advertised', () => {
  const rows = [row('p1', 'hrithik', 1, { cancelledAt: '2026-12-23T10:00:00Z' }), row('p2', 'hrithik', 2, { cancelledAt: new Date() })]
  assert.deepEqual(publicLineup(rows), [])
  assert.equal(isPublicLineupRow(rows[0]), false)
})
test('each artist appears once, earliest slot wins, slot order kept', () => {
  const rows = [row('p3', 'b', 3), row('p1', 'a', 2), row('p2', 'a', 1)]
  assert.deepEqual(publicLineup(rows).map((r) => r.id), ['p2', 'p3'])
})
test('a duplicate whose first row is cancelled still shows once from the live row', () => {
  const rows = [row('p1', 'a', 1, { cancelledAt: '2026-12-20' }), row('p2', 'a', 2)]
  assert.deepEqual(publicLineup(rows).map((r) => r.id), ['p2'])
})
test('dedupe also works when only artist.id is selected', () => {
  const rows = [{ id: 'x', slot: 1, artist: { id: 'a' } }, { id: 'y', slot: 2, artist: { id: 'a' } }]
  assert.deepEqual(publicLineup(rows).map((r) => r.id), ['x'])
})
test('an unpaid buy-in is hidden (awaiting or marked paid, not yet confirmed)', () => {
  assert.equal(isPublicLineupRow(row('p', 'a', 1, { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'AWAITING_PAYMENT' })), false)
  assert.equal(isPublicLineupRow(row('p', 'a', 1, { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'PAID_MARKED' })), false)
})
test('a paid buy-in, a free slot, a paid-fee slot and a legacy buy-in with no pay step are shown', () => {
  assert.equal(isPublicLineupRow(row('p', 'a', 1, { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'CONFIRMED' })), true)
  assert.equal(isPublicLineupRow(row('p', 'a', 1, { compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: null })), true)
  assert.equal(isPublicLineupRow(row('p', 'a', 1)), true)
  assert.equal(isPublicLineupRow(row('p', 'a', 1, { compensationType: 'PAID', feeAmount: 1000, directPayStatus: 'AWAITING_PAYMENT' })), true)
})
test('null / empty input -> empty lineup (the page shows its empty copy)', () => {
  assert.deepEqual(publicLineup(null), [])
  assert.deepEqual(publicLineup([]), [])
})
test('prisma where matches the pure rule: not cancelled, unpaid buy-in excluded', () => {
  assert.equal(PUBLIC_LINEUP_WHERE.cancelledAt, null)
  const ors = JSON.stringify(PUBLIC_LINEUP_WHERE.OR)
  assert.match(ors, /"not":"BUY_IN"/)
  assert.match(ors, /"notIn":\["AWAITING_PAYMENT","PAID_MARKED"\]/)
  assert.match(ors, /"directPayStatus":null/)
})

console.log(`\n${passed} passed`)
