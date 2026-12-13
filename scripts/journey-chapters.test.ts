// GEN-2612-002 (13 Dec) - self-tests for "My Journey" guided chapters P1a,
// src/lib/journey-chapters.ts. Regression shape: on origin/qa the module does
// not exist, so this fails; on the branch it passes.
//
//   npx tsx scripts/journey-chapters.test.ts
import assert from 'node:assert/strict'
import {
  JOURNEY_CHAPTERS,
  JOURNEY_CHAPTER_LIMITS,
  JOURNEY_TERMS_VERSION,
  chaptersFromJson,
  countWords,
  initialChapters,
  isPublishable,
  journeyWordCount,
  normaliseChapters,
  planJourneyPatch,
  readingMinutes,
  showPublicJourney,
  stripHtml,
} from '../src/lib/journey-chapters'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ')

test('chapter order and limits', () => {
  assert.deepEqual([...JOURNEY_CHAPTERS], ['roots', 'spark', 'firstStage', 'struggle', 'breakthrough', 'today', 'next'])
  for (const k of JOURNEY_CHAPTERS) assert.deepEqual(JOURNEY_CHAPTER_LIMITS[k], { minWords: 0, maxWords: 800 })
  assert.equal(JOURNEY_TERMS_VERSION, '2026-12-13-display-v1')
})

test('stripHtml removes tags, script bodies and stray brackets', () => {
  assert.equal(stripHtml('<b>Hi</b> there'), 'Hi there')
  assert.equal(stripHtml('a<script>alert(1)</script>b'), 'ab')
  assert.equal(stripHtml('a > b'), 'a  b')
  assert.equal(stripHtml('x < y'), 'x  y')
  assert.equal(stripHtml('<img src=x onerror=alert(1)>ok'), 'ok')
})

test('countWords', () => {
  assert.equal(countWords(''), 0)
  assert.equal(countWords('   '), 0)
  assert.equal(countWords(null), 0)
  assert.equal(countWords(' one  two\nthree '), 3)
})

test('normaliseChapters keeps known keys, trims, strips HTML, drops empties', () => {
  const r = normaliseChapters({ roots: '  <p>Pune</p>  ', bogus: 'x', spark: '   ', today: 'Now' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.chapters, { roots: 'Pune', today: 'Now' })
})

test('normaliseChapters: exactly 800 words is fine, 801 is a field error (not cut)', () => {
  assert.equal(normaliseChapters({ roots: words(800) }).ok, true)
  const r = normaliseChapters({ roots: words(801), spark: 'ok' })
  assert.equal(r.ok, false)
  assert.equal(r.errors.roots, 'TOO_LONG')
  assert.equal(r.chapters.roots, undefined)
  assert.equal(r.chapters.spark, 'ok')
})

test('normaliseChapters: non-string value is NOT_TEXT; non-object input is empty', () => {
  assert.equal(normaliseChapters({ roots: 5 }).errors.roots, 'NOT_TEXT')
  assert.deepEqual(normaliseChapters('x'), { chapters: {}, errors: {}, ok: true })
  assert.deepEqual(normaliseChapters([1]).chapters, {})
  assert.deepEqual(normaliseChapters(null).chapters, {})
})

test('word count and reading minutes (200 wpm, min 1, rounded up)', () => {
  assert.equal(journeyWordCount(null), 0)
  assert.equal(readingMinutes({}), 1)
  assert.equal(readingMinutes({ roots: words(200) }), 1)
  assert.equal(readingMinutes({ roots: words(200), spark: words(1) }), 2)
  assert.equal(journeyWordCount({ roots: words(600), today: words(600) }), 1200)
  assert.equal(readingMinutes({ roots: words(600), today: words(600) }), 6)
})

test('isPublishable: >= 2 chapters with >= 50 words', () => {
  assert.equal(isPublishable(null), false)
  assert.equal(isPublishable({ roots: words(50) }), false)
  assert.equal(isPublishable({ roots: words(50), spark: words(49) }), false)
  assert.equal(isPublishable({ roots: words(50), spark: words(50) }), true)
  assert.equal(isPublishable({ roots: words(500), next: words(50), today: 'x' }), true)
})

test('chaptersFromJson is lenient', () => {
  assert.deepEqual(chaptersFromJson(null), {})
  assert.deepEqual(chaptersFromJson({ roots: 'a', spark: 3, x: 'y', today: ' ' }), { roots: 'a' })
})

test('initialChapters: stored chapters win; else old Journey text goes into Today', () => {
  assert.deepEqual(initialChapters({ journeyChapters: { roots: 'a' }, journey: 'old' }), { roots: 'a' })
  assert.deepEqual(initialChapters({ journeyChapters: null, journey: '  old story ' }), { today: 'old story' })
  assert.deepEqual(initialChapters({ journeyChapters: {}, journey: '' }), {})
  assert.deepEqual(initialChapters({ journeyChapters: null, journey: null }), {})
})

test('showPublicJourney needs switch ON + PUBLIC + published + some text', () => {
  const base = { enabled: true, visibility: 'PUBLIC', publishedAt: new Date(), chapters: { roots: 'a' } }
  assert.equal(showPublicJourney(base), true)
  assert.equal(showPublicJourney({ ...base, enabled: false }), false)
  assert.equal(showPublicJourney({ ...base, visibility: 'PRIVATE' }), false)
  assert.equal(showPublicJourney({ ...base, publishedAt: null }), false)
  assert.equal(showPublicJourney({ ...base, chapters: {} }), false)
})

// --- API plan (PATCH /api/artists/me) -----------------------------------
const NOW = new Date('2026-12-13T10:00:00Z')
const fresh = { journeyChapters: null, journeyPublishedAt: null }
const two = { roots: words(60), spark: words(60) }

test('API: no journey fields -> no-op, even when switch OFF', () => {
  assert.deepEqual(planJourneyPatch({}, { enabled: false, current: fresh }), { ok: true, data: {} })
})

test('API: switch OFF -> 400 JOURNEY_DISABLED for any journey field', () => {
  for (const body of [{ journeyChapters: two }, { journeyVisibility: 'PUBLIC' }, { publish: true }, { agreeTerms: true }]) {
    const r = planJourneyPatch(body, { enabled: false, current: fresh })
    assert.deepEqual(r, { ok: false, status: 400, error: 'JOURNEY_DISABLED' })
  }
})

test('API: save draft sets chapters + journeyUpdatedAt, no publish fields', () => {
  const r = planJourneyPatch({ journeyChapters: { roots: ' <i>hi</i> ' } }, { enabled: true, current: fresh, now: NOW })
  assert.deepEqual(r, { ok: true, data: { journeyChapters: { roots: 'hi' }, journeyUpdatedAt: NOW } })
})

test('API: over-limit chapter -> 400 JOURNEY_INVALID with field error', () => {
  const r = planJourneyPatch({ journeyChapters: { struggle: words(801) } }, { enabled: true, current: fresh })
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.error, 'JOURNEY_INVALID')
    assert.deepEqual(r.fieldErrors, { struggle: 'TOO_LONG' })
  }
})

test('API: bad visibility / language / publish type -> 400', () => {
  const c = { enabled: true, current: fresh }
  assert.equal((planJourneyPatch({ journeyVisibility: 'FRIENDS' }, c) as any).error, 'JOURNEY_VISIBILITY_INVALID')
  assert.equal((planJourneyPatch({ journeyLanguage: 'english' }, c) as any).error, 'JOURNEY_LANGUAGE_INVALID')
  assert.equal((planJourneyPatch({ publish: 'yes' }, c) as any).error, 'JOURNEY_PUBLISH_INVALID')
})

test('API: publish requires the checkbox', () => {
  const r = planJourneyPatch({ journeyChapters: two, publish: true }, { enabled: true, current: fresh })
  assert.equal((r as any).error, 'JOURNEY_TERMS_REQUIRED')
  const r2 = planJourneyPatch({ journeyChapters: two, publish: true, agreeTerms: 'true' }, { enabled: true, current: fresh })
  assert.equal((r2 as any).error, 'JOURNEY_TERMS_REQUIRED')
})

test('API: publish requires publishable chapters (sent or stored)', () => {
  const c = { enabled: true, current: fresh }
  assert.equal((planJourneyPatch({ journeyChapters: { roots: words(60) }, publish: true, agreeTerms: true }, c) as any).error, 'JOURNEY_NOT_PUBLISHABLE')
  assert.equal((planJourneyPatch({ publish: true, agreeTerms: true }, c) as any).error, 'JOURNEY_NOT_PUBLISHABLE')
  const stored = planJourneyPatch({ publish: true, agreeTerms: true }, { enabled: true, current: { journeyChapters: two, journeyPublishedAt: null }, now: NOW })
  assert.equal(stored.ok, true)
})

test('API: first publish sets publishedAt + terms version + PUBLIC', () => {
  const r = planJourneyPatch({ journeyChapters: two, publish: true, agreeTerms: true }, { enabled: true, current: fresh, now: NOW })
  assert.equal(r.ok, true)
  if (r.ok) {
    assert.equal(r.data.journeyPublishedAt, NOW)
    assert.equal(r.data.journeyTermsVersion, JOURNEY_TERMS_VERSION)
    assert.equal(r.data.journeyVisibility, 'PUBLIC')
  }
})

test('API: re-publish keeps the first publishedAt', () => {
  const first = new Date('2026-12-01T00:00:00Z')
  const r = planJourneyPatch({ publish: true, agreeTerms: true }, { enabled: true, current: { journeyChapters: two, journeyPublishedAt: first }, now: NOW })
  assert.equal(r.ok, true)
  if (r.ok) assert.equal(r.data.journeyPublishedAt, undefined)
})

test('API: unpublish = visibility PRIVATE', () => {
  const r = planJourneyPatch({ publish: false }, { enabled: true, current: fresh })
  assert.deepEqual(r, { ok: true, data: { journeyVisibility: 'PRIVATE' } })
})

console.log(`\n${passed} passed, 0 failed`)
