// GEN-2612-018 - every venue booking stage x viewer role.
//   npx tsx scripts/venue-turn-state.test.ts
import assert from 'node:assert/strict'
import { venueTurnState, venueTurnStage, fillTurnMessage, venuePendingForPublish, TURN_TONE_TO_STATUS } from '../src/lib/venue-turn-state'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const REQUEST = { status: 'PENDING', directPayStatus: null }
const ACCEPTED = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }
const MARKED = { status: 'PENDING', directPayStatus: 'PAID_MARKED' }
const CONFIRMED = { status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }
const CONFIRMED_ONLINE = { status: 'CONFIRMED', directPayStatus: null }
const DECLINED = { status: 'CANCELLED', directPayStatus: null }
const EXPIRED = { status: 'CANCELLED', directPayStatus: 'EXPIRED' }
const CANCELLED_BY_ORG = { status: 'CANCELLED', directPayStatus: 'CANCELLED', cancelledBy: 'ORGANISER' }

test('organiser: every stage', () => {
  assert.deepEqual(venueTurnState(REQUEST, 'ORGANISER'), { stage: 'REQUEST_SENT', tone: 'amber', messageKey: 'orgRequestSent', action: 'MESSAGE_OWNER' })
  assert.deepEqual(venueTurnState(ACCEPTED, 'ORGANISER'), { stage: 'ACCEPTED_UNPAID', tone: 'orange', messageKey: 'orgPayNow', action: 'PAY_NOW' })
  assert.deepEqual(venueTurnState(MARKED, 'ORGANISER'), { stage: 'MARKED_PAID', tone: 'amber', messageKey: 'orgMarkedPaid', action: null })
  assert.deepEqual(venueTurnState(CONFIRMED, 'ORGANISER'), { stage: 'CONFIRMED', tone: 'green', messageKey: 'confirmed', action: null })
  assert.deepEqual(venueTurnState(CONFIRMED_ONLINE, 'ORGANISER'), { stage: 'CONFIRMED', tone: 'green', messageKey: 'confirmed', action: null })
  assert.deepEqual(venueTurnState(DECLINED, 'ORGANISER'), { stage: 'DECLINED', tone: 'red', messageKey: 'orgDeclined', action: 'CHOOSE_VENUE' })
  assert.deepEqual(venueTurnState(EXPIRED, 'ORGANISER'), { stage: 'EXPIRED', tone: 'red', messageKey: 'expired', action: 'CHOOSE_VENUE' })
  assert.deepEqual(venueTurnState(CANCELLED_BY_ORG, 'ORGANISER'), { stage: 'CANCELLED', tone: 'red', messageKey: 'cancelled', action: 'CHOOSE_VENUE' })
})

test('venue owner: mirrors the organiser', () => {
  assert.deepEqual(venueTurnState(REQUEST, 'VENUE_OWNER'), { stage: 'REQUEST_SENT', tone: 'orange', messageKey: 'ownerAcceptOrReject', action: 'ACCEPT_REJECT' })
  assert.deepEqual(venueTurnState(ACCEPTED, 'VENUE_OWNER'), { stage: 'ACCEPTED_UNPAID', tone: 'amber', messageKey: 'ownerWaitingPayment', action: null })
  assert.deepEqual(venueTurnState(MARKED, 'VENUE_OWNER'), { stage: 'MARKED_PAID', tone: 'orange', messageKey: 'ownerConfirmPaid', action: 'CONFIRM_RECEIVED' })
  assert.deepEqual(venueTurnState(CONFIRMED, 'VENUE_OWNER'), { stage: 'CONFIRMED', tone: 'green', messageKey: 'confirmed', action: null })
  assert.deepEqual(venueTurnState(DECLINED, 'VENUE_OWNER'), { stage: 'DECLINED', tone: 'red', messageKey: 'cancelled', action: null })
  assert.deepEqual(venueTurnState(EXPIRED, 'VENUE_OWNER'), { stage: 'EXPIRED', tone: 'red', messageKey: 'expired', action: null })
  assert.deepEqual(venueTurnState(CANCELLED_BY_ORG, 'VENUE_OWNER'), { stage: 'CANCELLED', tone: 'red', messageKey: 'cancelled', action: null })
})

test('the two sides never both wait or both act on an open booking', () => {
  for (const b of [REQUEST, ACCEPTED, MARKED]) {
    const o = venueTurnState(b, 'ORGANISER')!.tone
    const w = venueTurnState(b, 'VENUE_OWNER')!.tone
    assert.deepEqual([o, w].sort(), ['amber', 'orange'])
  }
})

test('stage edge cases', () => {
  assert.equal(venueTurnState(null, 'ORGANISER'), null)
  assert.equal(venueTurnStage({ status: 'REFUNDED', directPayStatus: 'CONFIRMED', cancelledBy: 'ORGANISER' }), 'CANCELLED')
  assert.equal(venueTurnStage({ status: 'CANCELLED', directPayStatus: 'AWAITING_PAYMENT', cancelledBy: 'VENUE_OWNER' }), 'DECLINED')
  assert.equal(venueTurnStage({ status: 'PENDING', directPayStatus: 'EXPIRED' }), 'EXPIRED')
})

test('tones use existing STATUS_TONE keys', () => {
  assert.deepEqual(TURN_TONE_TO_STATUS, { amber: 'gold', orange: 'orange', green: 'sage', red: 'error' })
})

test('fillTurnMessage', () => {
  assert.equal(fillTurnMessage('Your turn: pay {amount} to {owner} by {deadline}', { amount: '₹6,000', owner: 'Blue Room', deadline: '24 Dec, 18:00' }), 'Your turn: pay ₹6,000 to Blue Room by 24 Dec, 18:00')
  assert.equal(fillTurnMessage('Waiting for {owner}', {}), 'Waiting for {owner}')
})

test('publish label: venue still pending', () => {
  assert.equal(venuePendingForPublish(REQUEST), true)
  assert.equal(venuePendingForPublish(ACCEPTED), true)
  assert.equal(venuePendingForPublish(MARKED), true)
  assert.equal(venuePendingForPublish(CONFIRMED), false)
  assert.equal(venuePendingForPublish(DECLINED), false)
  assert.equal(venuePendingForPublish(null), false)
})

// Part C (23 Dec 2026) - an owner cancel AFTER confirm is not a "decline".
test('owner cancels a confirmed booking: organiser sees "venue owner cancelled", not declined', () => {
  const b = { status: 'CANCELLED', directPayStatus: 'CANCELLED', cancelledBy: 'VENUE_OWNER', confirmedAt: '2026-12-20T10:00:00Z' }
  assert.equal(venueTurnStage(b), 'OWNER_CANCELLED')
  assert.equal(venueTurnState(b, 'ORGANISER')?.messageKey, 'orgOwnerCancelledConfirmed')
  assert.equal(venueTurnState(b, 'ORGANISER')?.action, 'CHOOSE_VENUE')
  assert.equal(venueTurnState(b, 'VENUE_OWNER')?.messageKey, 'cancelled')
  // Never confirmed -> still a decline.
  assert.equal(venueTurnStage({ ...b, confirmedAt: null }), 'DECLINED')
})

// B1 (23 Dec 2026) - a refund running on a waiting booking is never "pay now".
test('refund in progress on an awaiting booking reads as cancelled, never pay now', () => {
  const b = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', onlineRefundStatus: 'PENDING' }
  assert.equal(venueTurnStage(b), 'CANCELLED')
  assert.notEqual(venueTurnState(b, 'ORGANISER')?.messageKey, 'orgPayNow')
  assert.notEqual(venueTurnState({ ...b, directPayStatus: 'PAID_MARKED' }, 'VENUE_OWNER')?.messageKey, 'ownerConfirmPaid')
})

console.log(`\n${passed} passed.`)
