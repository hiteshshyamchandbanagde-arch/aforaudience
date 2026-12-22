// GEN-2612-022 (22 Dec 2026) - self-tests for audience "Pay by UPI (you
// confirm)": mode availability (flag x organiser UPI ID), the 30-min hold
// expiry helper, and the audienceUpiState / transition state machine.
// Regression shape: on origin/qa src/lib/audience-upi.ts does not exist, so
// this fails; on the branch it passes.
//
//   npx tsx scripts/audience-upi.test.ts
import assert from 'node:assert/strict'
import {
  AUDIENCE_UPI_HOLD_MINUTES,
  audienceUpiCheckInBlock,
  buildUpiOutcomePush,
  buildUpiPaidMarkedPush,
  audienceUpiHoldExpiresAt,
  audienceUpiModeAvailability,
  audienceUpiPaidExpiresAt,
  audienceUpiState,
  audienceUpiTransition,
  isAudienceUpiHoldExpired,
  parseUtr,
  resolveAudienceUpiMode,
  upiPayUri,
  utrLast4,
} from '../src/lib/audience-upi'
import { isFlagOn } from '../src/lib/feature-flags'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const MIN = 60 * 1000
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0)

// --- flag ---
test('AUDIENCE_UPI flag OFF by default', () => assert.equal(isFlagOn('AUDIENCE_UPI', {}), false))
test('AUDIENCE_UPI flag ON only for "1"', () => {
  assert.equal(isFlagOn('AUDIENCE_UPI', { FLAG_AUDIENCE_UPI: '1' }), true)
  assert.equal(isFlagOn('AUDIENCE_UPI', { FLAG_AUDIENCE_UPI: 'true' }), false)
})

// --- mode availability: flag x organiser UPI ---
test('flag OFF + UPI ID -> hidden', () => assert.equal(audienceUpiModeAvailability(false, 'org@okaxis'), 'hidden'))
test('flag OFF + no UPI ID -> hidden', () => assert.equal(audienceUpiModeAvailability(false, null), 'hidden'))
test('flag ON + no UPI ID -> needsUpiId', () => assert.equal(audienceUpiModeAvailability(true, null), 'needsUpiId'))
test('flag ON + blank UPI ID -> needsUpiId', () => assert.equal(audienceUpiModeAvailability(true, '  '), 'needsUpiId'))
test('flag ON + invalid UPI ID -> needsUpiId', () => assert.equal(audienceUpiModeAvailability(true, 'not-a-upi'), 'needsUpiId'))
test('flag ON + UPI ID -> selectable', () => assert.equal(audienceUpiModeAvailability(true, 'org@okaxis'), 'selectable'))

// --- UTR ---
test('UTR 12 digits ok', () => assert.deepEqual(parseUtr('123456789012'), { ok: true, value: '123456789012' }))
test('UTR spaces ignored', () => assert.deepEqual(parseUtr(' 1234 5678 9012 '), { ok: true, value: '123456789012' }))
test('UTR 11 digits refused', () => assert.equal(parseUtr('12345678901').ok, false))
test('UTR 13 digits refused', () => assert.equal(parseUtr('1234567890123').ok, false))
test('UTR letters refused', () => assert.equal(parseUtr('12345678901a').ok, false))
test('UTR non-string refused', () => assert.equal(parseUtr(123456789012).ok, false))
test('UTR last 4', () => {
  assert.equal(utrLast4('123456789012'), '9012')
  assert.equal(utrLast4(null), '')
})

// --- expiry helper ---
test('hold is 30 minutes', () => {
  assert.equal(AUDIENCE_UPI_HOLD_MINUTES, 30)
  assert.equal(audienceUpiHoldExpiresAt(NOW).getTime(), NOW + 30 * MIN)
})
const fresh = { status: 'PENDING', paymentMethod: 'DIRECT', expiresAt: new Date(NOW + 30 * MIN) }
test('unpaid at 29 min -> still held', () => assert.equal(isAudienceUpiHoldExpired(fresh, NOW + 29 * MIN), false))
test('unpaid at exactly 30 min -> still held (boundary)', () => assert.equal(isAudienceUpiHoldExpired(fresh, NOW + 30 * MIN), false))
test('unpaid after 30 min -> released', () => assert.equal(isAudienceUpiHoldExpired(fresh, NOW + 31 * MIN), true))
const paid = { ...fresh, upiPaidMarkedAt: new Date(NOW + 10 * MIN) }
test('paid-marked never expires by the hold, even long after 30 min', () =>
  assert.equal(isAudienceUpiHoldExpired(paid, NOW + 5 * 24 * 60 * MIN), false))
test('paid-marked expiry = event end (never before the event)', () => {
  const end = new Date(NOW + 3 * 24 * 60 * MIN)
  assert.equal(audienceUpiPaidExpiresAt(end).getTime(), end.getTime())
})
test('confirmed booking never expired', () =>
  assert.equal(isAudienceUpiHoldExpired({ ...fresh, status: 'CONFIRMED' }, NOW + 60 * MIN), false))

// --- state ---
test('state: fresh -> AWAITING_PAYMENT', () => assert.equal(audienceUpiState(fresh, NOW), 'AWAITING_PAYMENT'))
test('state: paid -> PAID_MARKED', () => assert.equal(audienceUpiState(paid, NOW + 11 * MIN), 'PAID_MARKED'))
test('state: confirmed -> CONFIRMED', () => assert.equal(audienceUpiState({ ...paid, status: 'CONFIRMED' }, NOW), 'CONFIRMED'))
test('state: cancelled -> CANCELLED', () => assert.equal(audienceUpiState({ ...paid, status: 'CANCELLED' }, NOW), 'CANCELLED'))
test('state: unpaid past hold -> EXPIRED', () => assert.equal(audienceUpiState(fresh, NOW + 31 * MIN), 'EXPIRED'))

// --- transitions ---
test('audience marks paid from AWAITING', () =>
  assert.deepEqual(audienceUpiTransition('AWAITING_PAYMENT', 'markPaid', 'AUDIENCE'), { ok: true, next: 'PAID_MARKED' }))
test('organiser cannot mark paid', () => {
  const r = audienceUpiTransition('AWAITING_PAYMENT', 'markPaid', 'ORGANISER')
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.status, 403)
})
test('mark paid twice refused', () => assert.equal(audienceUpiTransition('PAID_MARKED', 'markPaid', 'AUDIENCE').ok, false))
test('mark paid after expiry refused', () => assert.equal(audienceUpiTransition('EXPIRED', 'markPaid', 'AUDIENCE').ok, false))
test('organiser confirms PAID_MARKED', () =>
  assert.deepEqual(audienceUpiTransition('PAID_MARKED', 'confirmReceived', 'ORGANISER'), { ok: true, next: 'CONFIRMED' }))
test('organiser may confirm before the tap (money arrived first)', () =>
  assert.deepEqual(audienceUpiTransition('AWAITING_PAYMENT', 'confirmReceived', 'ORGANISER'), { ok: true, next: 'CONFIRMED' }))
test('audience cannot confirm', () => {
  const r = audienceUpiTransition('PAID_MARKED', 'confirmReceived', 'AUDIENCE')
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.status, 403)
})
test('confirm twice refused', () => assert.equal(audienceUpiTransition('CONFIRMED', 'confirmReceived', 'ORGANISER').ok, false))
test('confirm a cancelled booking refused', () => assert.equal(audienceUpiTransition('CANCELLED', 'confirmReceived', 'ORGANISER').ok, false))
test('not received from PAID_MARKED -> CANCELLED', () =>
  assert.deepEqual(audienceUpiTransition('PAID_MARKED', 'notReceived', 'ORGANISER'), { ok: true, next: 'CANCELLED' }))
test('not received on a confirmed booking refused', () =>
  assert.equal(audienceUpiTransition('CONFIRMED', 'notReceived', 'ORGANISER').ok, false))
test('audience cannot say not received', () => assert.equal(audienceUpiTransition('PAID_MARKED', 'notReceived', 'AUDIENCE').ok, false))

// --- check-in ---
test('check-in: awaiting confirmation blocked with a reason', () => {
  assert.match(audienceUpiCheckInBlock(paid) || '', /not confirmed/i)
  assert.match(audienceUpiCheckInBlock(fresh) || '', /not confirmed/i)
})
test('check-in: confirmed UPI ticket allowed', () =>
  assert.equal(audienceUpiCheckInBlock({ ...paid, status: 'CONFIRMED', upiConfirmedAt: new Date(NOW) }), null))
test('check-in: other payment methods untouched', () =>
  assert.equal(audienceUpiCheckInBlock({ status: 'PENDING', paymentMethod: 'ONLINE' }), null))

// --- QR payload ---
test('upi:// link carries payee, amount, booking ref', () => {
  const u = upiPayUri({ pa: 'org@okaxis', pn: 'Open Mic Co', am: 250, tn: 'AFA-ABC123' })
  assert.ok(u.startsWith('upi://pay?'))
  const q = new URLSearchParams(u.slice('upi://pay?'.length))
  assert.equal(q.get('pa'), 'org@okaxis')
  assert.equal(q.get('pn'), 'Open Mic Co')
  assert.equal(q.get('am'), '250.00')
  assert.equal(q.get('cu'), 'INR')
  assert.equal(q.get('tn'), 'AFA-ABC123')
})

// --- event create/edit mode resolution ---
test('other modes fall through (null)', () => {
  assert.equal(resolveAudienceUpiMode('PAY_AT_ENTRY', true, true, 'org@okaxis'), null)
  assert.equal(resolveAudienceUpiMode(undefined, true, true, 'org@okaxis'), null)
})
test('flag OFF: UPI_DIRECT refused', () => assert.equal(resolveAudienceUpiMode('UPI_DIRECT', true, false, 'org@okaxis')?.ok, false))
test('flag OFF: an already-UPI event keeps its mode', () =>
  assert.deepEqual(resolveAudienceUpiMode('UPI_DIRECT', true, false, 'org@okaxis', 'UPI_DIRECT'), { ok: true, mode: 'UPI_DIRECT' }))
test('flag ON, no UPI ID: refused with UPI_ID_REQUIRED', () => {
  const r = resolveAudienceUpiMode('UPI_DIRECT', true, true, null)
  assert.equal(r?.ok, false)
  if (r && !r.ok) assert.equal(r.body.code, 'UPI_ID_REQUIRED')
})
test('flag ON, unpriced: refused (price required)', () => assert.equal(resolveAudienceUpiMode('UPI_DIRECT', false, true, 'org@okaxis')?.ok, false))
test('flag ON, priced, UPI ID: UPI_DIRECT', () =>
  assert.deepEqual(resolveAudienceUpiMode('UPI_DIRECT', true, true, 'org@okaxis'), { ok: true, mode: 'UPI_DIRECT' }))

// --- pushes ---
test('organiser push: name, seats, amount, UTR last 4, link to Sales', () => {
  const p = buildUpiPaidMarkedPush({ name: 'Asha', seats: 2, amount: 500, utr: '123456789012', eventTitle: 'Open Mic', eventId: 'ev1' })
  assert.match(p.body, /Asha/)
  assert.match(p.body, /2 seats/)
  assert.match(p.body, /₹500/)
  assert.match(p.body, /9012/)
  assert.doesNotMatch(p.body, /12345678/)
  assert.equal(p.url, '/dashboard/organiser/events/ev1/sales')
})
test('audience push: confirmed / not received', () => {
  assert.match(buildUpiOutcomePush({ outcome: 'CONFIRMED', organiserName: 'Mic Co', eventTitle: 'Open Mic' }).body, /ticket/i)
  assert.match(buildUpiOutcomePush({ outcome: 'CANCELLED', organiserName: 'Mic Co', eventTitle: 'Open Mic' }).body, /cancelled/i)
})

console.log(`\n${passed} audience-upi self-tests passed`)
