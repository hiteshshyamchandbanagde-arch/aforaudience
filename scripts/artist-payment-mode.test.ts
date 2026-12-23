// B5 (23 Dec 2026) - self-tests for src/lib/artist-payment-mode.ts ("How
// will artists pay the buy-in?"). Run with tsx:
//
//   npx tsx scripts/artist-payment-mode.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  parseArtistPaymentMode,
  defaultArtistPaymentMode,
  resolveArtistPaymentMode,
  artistMayPayOnline,
  artistMayPayDirect,
  directUnderOtherWays,
  atVenueApprovalData,
} from '../src/lib/artist-payment-mode'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('parse keeps the three modes and nothing else', () => {
  assert.equal(parseArtistPaymentMode('ONLINE'), 'ONLINE')
  assert.equal(parseArtistPaymentMode('AT_VENUE'), 'AT_VENUE')
  assert.equal(parseArtistPaymentMode('EITHER'), 'EITHER')
  assert.equal(parseArtistPaymentMode('online'), null)
  assert.equal(parseArtistPaymentMode(null), null)
  assert.equal(parseArtistPaymentMode(3), null)
})

test('default: Online when Razorpay is connected, else At the venue', () => {
  assert.equal(defaultArtistPaymentMode(true), 'ONLINE')
  assert.equal(defaultArtistPaymentMode(false), 'AT_VENUE')
})

test('resolve: only a Buy-in keeps a mode', () => {
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'PAID', requested: 'ONLINE', organiserConnected: true }), { ok: true, value: null })
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'FREE', requested: 'AT_VENUE', organiserConnected: false }), { ok: true, value: null })
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'BUY_IN', requested: 'AT_VENUE', organiserConnected: false }), { ok: true, value: 'AT_VENUE' })
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'BUY_IN', requested: 'EITHER', organiserConnected: true }), { ok: true, value: 'EITHER' })
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'BUY_IN', requested: undefined, organiserConnected: true }), { ok: true, value: null })
})

test('resolve: Online without a Razorpay connection is refused', () => {
  const r = resolveArtistPaymentMode({ compensationType: 'BUY_IN', requested: 'ONLINE', organiserConnected: false })
  assert.equal(r.ok, false)
  assert.deepEqual(resolveArtistPaymentMode({ compensationType: 'BUY_IN', requested: 'ONLINE', organiserConnected: true }), { ok: true, value: 'ONLINE' })
})

test('ONLINE: online only', () => {
  assert.equal(artistMayPayOnline('ONLINE'), true)
  assert.equal(artistMayPayDirect('ONLINE'), false)
  assert.equal(directUnderOtherWays('ONLINE'), false)
})

test('AT_VENUE: no online button, direct way shown plainly', () => {
  assert.equal(artistMayPayOnline('AT_VENUE'), false)
  assert.equal(artistMayPayDirect('AT_VENUE'), true)
  assert.equal(directUnderOtherWays('AT_VENUE'), false)
})

test('EITHER: both, the direct way under Other ways to pay', () => {
  assert.equal(artistMayPayOnline('EITHER'), true)
  assert.equal(artistMayPayDirect('EITHER'), true)
  assert.equal(directUnderOtherWays('EITHER'), true)
})

test('null (older event): behaves as today, both ways, no grouping', () => {
  assert.equal(artistMayPayOnline(null), true)
  assert.equal(artistMayPayDirect(null), true)
  assert.equal(directUnderOtherWays(null), false)
})

test('AT_VENUE Buy-in is confirmed on approval with no expiry', () => {
  assert.deepEqual(atVenueApprovalData('AT_VENUE', 'BUY_IN'), { paymentMethod: 'AT_ENTRY', directPayStatus: null, expiresAt: null })
  assert.equal(atVenueApprovalData('AT_VENUE', 'PAID'), null)
  assert.equal(atVenueApprovalData('ONLINE', 'BUY_IN'), null)
  assert.equal(atVenueApprovalData('EITHER', 'BUY_IN'), null)
  assert.equal(atVenueApprovalData(null, 'BUY_IN'), null)
})

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('server refuses an artist payment order for an At the venue buy-in', () => {
  const route = src('src/app/api/performances/[id]/pay-online/route.ts')
  assert.match(route, /artistMayPayOnline\(p\.event\.artistPaymentMode\)/)
  assert.match(route, /code: 'at_venue'/)
})

test('approval uses the At the venue data before the 48 h direct-pay step', () => {
  const route = src('src/app/api/applications/[id]/route.ts')
  assert.match(route, /atVenueApprovalData\(application\.event\.artistPaymentMode, validCompType\) \?\? performanceDirectPayCreateData\(/)
})

test('Edit Event no longer promises a different amount per artist, in any language', () => {
  // Approve has no amount step, so the hint keeps only its first sentence.
  for (const loc of ['en', 'hi', 'mr', 'te', 'ta', 'kn', 'ml', 'gu', 'bn', 'de', 'fr', 'es']) {
    const file = src(`src/lib/i18n/dictionaries/${loc}.ts`)
    const block = file.slice(file.indexOf('    editEvent: {'))
    const hint = block.match(/paymentTermsHint: "([^"]*)"/)![1]
    assert.equal((hint.match(/[.।]/g) ?? []).length, 1, `${loc}: one sentence, got "${hint}"`)
  }
  const en = src('src/lib/i18n/dictionaries/en.ts')
  assert.match(en.slice(en.indexOf('    editEvent: {')), /paymentTermsHint: "Shown to Artists before they apply\."/)
})

console.log(`\n${passed} passed`)
