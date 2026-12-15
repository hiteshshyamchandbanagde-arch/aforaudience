// BUG-2612-017 - one person = +1 for one artist per show. Self-tests for
// src/lib/plus-one-rule.ts. Run with tsx:
//
//   npx tsx scripts/plus-one-rule.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isLivePerformance, plusOneConflict, plusOneConflictMessage, supportingPledge, type PlusOnePledgeRow } from '../src/lib/plus-one-rule'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-15T12:00:00Z')
const USER = 'u-atul'
const perfB = { id: 'perf-b', eventId: 'ev-1', artistUserId: 'u-artist-b' }
const pledgeA = (over: Partial<PlusOnePledgeRow> = {}): PlusOnePledgeRow => ({
  performanceId: 'perf-a',
  eventId: 'ev-1',
  artistDisplayName: 'Hrithik Roshan',
  booking: { status: 'CONFIRMED', expiresAt: null },
  ...over,
})

test('no pledges -> allowed', () => {
  assert.equal(plusOneConflict(USER, perfB, [], now), null)
})

test('already +1 for artist A on the same event -> B refused, message names A', () => {
  const c = plusOneConflict(USER, perfB, [pledgeA()], now)
  assert.deepEqual(c, { code: 'ALREADY_SUPPORTING', performanceId: 'perf-a', artistDisplayName: 'Hrithik Roshan' })
  assert.equal(plusOneConflictMessage(c!), "You're already Hrithik Roshan's +1 for this show. One person can support one artist per show.")
})

test('pledge on a different event -> allowed', () => {
  assert.equal(plusOneConflict(USER, perfB, [pledgeA({ eventId: 'ev-2' })], now), null)
})

test('cancelled booking does not block', () => {
  assert.equal(plusOneConflict(USER, perfB, [pledgeA({ booking: { status: 'CANCELLED', expiresAt: null } })], now), null)
})

test('expired PENDING booking does not block; live PENDING does', () => {
  assert.equal(plusOneConflict(USER, perfB, [pledgeA({ booking: { status: 'PENDING', expiresAt: new Date('2026-12-15T11:00:00Z') } })], now), null)
  assert.ok(plusOneConflict(USER, perfB, [pledgeA({ booking: { status: 'PENDING', expiresAt: new Date('2026-12-15T13:00:00Z') } })], now))
})

test('own performance refused', () => {
  const c = plusOneConflict('u-artist-b', perfB, [], now)
  assert.deepEqual(c, { code: 'OWN_PERFORMANCE' })
  assert.equal(plusOneConflictMessage(c!), "You can't be your own +1.")
})

test('a pledge on the same performance is not a conflict here (handled as "Already confirmed")', () => {
  assert.equal(plusOneConflict(USER, perfB, [pledgeA({ performanceId: 'perf-b' })], now), null)
})

test('no display name -> no username leak, generic wording', () => {
  const c = plusOneConflict(USER, perfB, [pledgeA({ artistDisplayName: null })], now)
  assert.equal(plusOneConflictMessage(c!), "You're already another artist's +1 for this show. One person can support one artist per show.")
})

test('existing double pledges: supportingPledge returns the first, does not throw', () => {
  const both = [pledgeA(), pledgeA({ performanceId: 'perf-b', artistDisplayName: 'B' })]
  assert.equal(supportingPledge('ev-1', both, now)?.performanceId, 'perf-a')
})

test('confirmPlusOne: rule + PlusOne create run under one per-user-per-event advisory lock', () => {
  const src = readFileSync(new URL('../src/lib/plus-one.ts', import.meta.url), 'utf8')
  assert.match(src, /pg_advisory_xact_lock\(hashtext\(/)
  assert.match(src, /plusOneConflict\(userId,/)
  assert.match(src, /tx\.plusOne\.create\(/)
  assert.doesNotMatch(src, /await prisma\.plusOne\.create\(/)
})

// Rule 2 (Hitesh, 15 Dec 2026): a performer on the lineup can't be a +1.
test('rule 2: performer on this event refused with the performing message', () => {
  const c = plusOneConflict(USER, perfB, [], now, { performing: true })
  assert.deepEqual(c, { code: 'PERFORMING' })
  assert.equal(plusOneConflictMessage(c!), "You're performing in this show, so you can't be a +1.")
})

test('rule 2: a cancelled performance is not live, so it does not block', () => {
  assert.equal(isLivePerformance({ cancelledAt: new Date('2026-12-01T00:00:00Z') }), false)
  assert.equal(isLivePerformance({ cancelledAt: null }), true)
  // performing is computed from live slots only -> false -> allowed
  assert.equal(plusOneConflict(USER, perfB, [], now, { performing: false }), null)
})

test('rule 2: performing in another event -> performing=false for this one -> allowed', () => {
  assert.equal(plusOneConflict(USER, { ...perfB, eventId: 'ev-2' }, [], now, { performing: false }), null)
})

test('rule 2: confirmPlusOne computes performing inside the lock from live slots on this event', () => {
  const src = readFileSync(new URL('../src/lib/plus-one.ts', import.meta.url), 'utf8')
  assert.match(src, /performance\.count\(\{ where: \{ eventId, \.\.\.LIVE_PERFORMANCE_WHERE, artist: \{ userId \} \} \}\)/)
  const tx = src.slice(src.indexOf('pg_advisory_xact_lock'), src.indexOf('tx.plusOne.create('))
  assert.match(tx, /isPerformingIn\(tx, userId, eventId\)/)
})

// Rule 3 (Hitesh, 15 Dec 2026): organiser's "audience only" switch.
test('rule 3: switch ON + user has an Artist profile -> refused with the organiser message', () => {
  const c = plusOneConflict(USER, perfB, [], now, { audienceOnly: true, hasArtistProfile: true })
  assert.deepEqual(c, { code: 'AUDIENCE_ONLY' })
  assert.equal(plusOneConflictMessage(c!), "The organiser wants audience members as +1s for this show, so artists can't be one.")
})

test('rule 3: switch ON + audience user (no Artist row) -> allowed', () => {
  assert.equal(plusOneConflict(USER, perfB, [], now, { audienceOnly: true, hasArtistProfile: false }), null)
})

test('rule 3: switch OFF + artist not on the lineup -> allowed', () => {
  assert.equal(plusOneConflict(USER, perfB, [], now, { audienceOnly: false, hasArtistProfile: true, performing: false }), null)
})

test('rule 3: switch OFF + performer -> still refused by rule 2', () => {
  assert.deepEqual(plusOneConflict(USER, perfB, [], now, { audienceOnly: false, hasArtistProfile: true, performing: true }), { code: 'PERFORMING' })
})

test('rule 3: confirmPlusOne reads the switch and the Artist row inside the lock', () => {
  const src = readFileSync(new URL('../src/lib/plus-one.ts', import.meta.url), 'utf8')
  const tx = src.slice(src.indexOf('pg_advisory_xact_lock'), src.indexOf('tx.plusOne.create('))
  assert.match(tx, /tx\.event\.findUnique\(\{ where: \{ id: eventId \}, select: \{ plusOneAudienceOnly: true \} \}\)/)
  assert.match(tx, /hasArtistProfile\(tx, userId\)/)
  assert.match(src, /artist\.count\(\{ where: \{ userId \} \}\)/)
})

console.log(`\n${passed} passed`)
