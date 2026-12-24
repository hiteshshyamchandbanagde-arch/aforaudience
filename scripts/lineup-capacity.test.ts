// 24 Dec 2026 - "full" counts every non-cancelled slot (unpaid buy-ins too),
// the same rule as POST /api/applications. B9 (#864) made GET /api/events
// drop unpaid buy-ins from `lineup`, and the artist Find gigs page and the
// organiser poster counted that public list, so a full show offered
// "Apply to perform" instead of "Join waitlist" (e2e waitlist-wallet-credit
// failed at line 145, run 51484634500). Fails on origin/qa: the helpers
// and the filledSlots wiring do not exist there.
//   npx tsx scripts/lineup-capacity.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countFilledSlots, FILLED_SLOT_WHERE, isLineupFull, publicLineup } from '../src/lib/public-lineup'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const paid = { artistId: 'a', slot: 1, compensationType: 'FREE', cancelledAt: null }
const unpaid = { artistId: 'b', slot: 2, compensationType: 'BUY_IN', directPayStatus: 'AWAITING_PAYMENT', buyInAmount: 200, cancelledAt: null }
const cancelled = { artistId: 'c', slot: 3, compensationType: 'FREE', cancelledAt: '2026-12-20T10:00:00Z' }

test('an unpaid buy-in holds a slot: 2 of 2 is full though the public lineup shows 1', () => {
  const rows = [paid, unpaid]
  assert.equal(publicLineup(rows).length, 1)
  assert.equal(countFilledSlots(rows), 2)
  assert.equal(isLineupFull(2, countFilledSlots(rows)), true)
})
test('a cancelled slot frees its place', () => {
  assert.equal(countFilledSlots([paid, cancelled]), 1)
  assert.equal(isLineupFull(2, countFilledSlots([paid, cancelled])), false)
})
test('no cap is never full; zero rows under a cap is open; over the cap is full', () => {
  assert.equal(isLineupFull(null, 99), false)
  assert.equal(isLineupFull(undefined, 99), false)
  assert.equal(isLineupFull(3, 0), false)
  assert.equal(isLineupFull(3, undefined), false)
  assert.equal(isLineupFull(1, 2), true)
  assert.equal(countFilledSlots(null), 0)
})
test('prisma where is exactly the POST /api/applications rule (cancelledAt null only)', () => {
  assert.deepEqual(FILLED_SLOT_WHERE, { cancelledAt: null })
  assert.match(read('src/app/api/applications/route.ts'), /performance\.count\(\{ where: \{ eventId, cancelledAt: null \} \}\)/)
})
test('GET /api/events returns filledSlots as a bare count and keeps the public lineup filtered', () => {
  const src = read('src/app/api/events/route.ts')
  assert.match(src, /_count: \{ select: \{ lineup: \{ where: FILLED_SLOT_WHERE \} \} \}/)
  assert.match(src, /lineup: \{ where: PUBLIC_LINEUP_WHERE/)
  assert.match(src, /lineup: publicLineup\(e\.lineup\), filledSlots: _count\?\.lineup \?\? 0/)
  // _count is destructured off so the raw relation count object is not echoed
  assert.match(src, /\(\{ _count, \.\.\.e \}: any\)/)
})
test('artist Find gigs decides "full" from filledSlots, not the public lineup length', () => {
  const src = read('src/app/dashboard/artist/events/page.tsx')
  assert.match(src, /isLineupFull\(event\.maxPerformers, event\.filledSlots\)/)
  assert.doesNotMatch(src, /lineup\.length >= event\.maxPerformers/)
})
test('organiser poster decides "full" from the slot count, names still from the public lineup', () => {
  const src = read('src/app/api/posters/organiser/[eventId]/route.tsx')
  assert.match(src, /_count: \{ select: \{ lineup: \{ where: FILLED_SLOT_WHERE \} \} \}/)
  assert.match(src, /isLineupFull\(event\.maxPerformers, event\._count\.lineup\)/)
  assert.match(src, /where: PUBLIC_LINEUP_WHERE/)
  assert.doesNotMatch(src, /lineup\.length >= event\.maxPerformers/)
})

console.log(`\n${passed} passed`)
