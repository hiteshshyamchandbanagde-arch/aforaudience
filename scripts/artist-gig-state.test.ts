// 23 Dec B2-C2/C4 - self-tests for src/lib/artist-gig-state.ts. Regression
// shape: on origin/qa the module does not exist (Find gigs showed APPROVED +
// Share Poster with a buy-in unpaid, and a withdrawn artist could never
// apply again), so this fails.
//   npx tsx scripts/artist-gig-state.test.ts
import assert from 'node:assert/strict'
import { canReapply, gigState, isWithdrawal } from '../src/lib/artist-gig-state'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const due = new Date('2026-12-25T14:30:00Z')
const unpaid = { id: 'p1', compensationType: 'BUY_IN', buyInAmount: 500, directPayStatus: 'AWAITING_PAYMENT', expiresAt: due, createdAt: '2026-12-20T10:00:00Z' }

test('approved + buy-in unpaid -> approvedUnpaid with amount and due date', () => {
  assert.deepEqual(gigState('APPROVED', [unpaid]), { kind: 'approvedUnpaid', performanceId: 'p1', amount: 500, dueBy: due })
  assert.equal(gigState('APPROVED', [{ ...unpaid, directPayStatus: 'PAID_MARKED' }]).kind, 'approvedUnpaid')
})
test('approved + paid / free -> confirmed (paid amount only for a paid buy-in)', () => {
  assert.deepEqual(gigState('APPROVED', [{ ...unpaid, directPayStatus: 'CONFIRMED' }]), { kind: 'confirmed', performanceId: 'p1', paidAmount: 500 })
  assert.deepEqual(gigState('APPROVED', [{ id: 'p2', compensationType: 'FREE' }]), { kind: 'confirmed', performanceId: 'p2', paidAmount: null })
})
test('artist withdrew -> withdrew on <date>; may apply again', () => {
  const at = '2026-12-21T09:00:00Z'
  const gone = { ...unpaid, cancelledAt: at, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED' }
  assert.deepEqual(gigState('APPROVED', [gone]), { kind: 'withdrew', at: new Date(at) })
  assert.equal(canReapply('APPROVED', [gone]), true)
  // Older self-cancel rows had no cancelledBy: still a withdrawal.
  assert.equal(isWithdrawal({ id: 'x', cancelledAt: at, cancelledBy: null }), true)
})
test('not a withdrawal: organiser cancelled, payment step expired, still active, never approved', () => {
  const at = '2026-12-21T09:00:00Z'
  assert.equal(canReapply('APPROVED', [{ ...unpaid, cancelledAt: at, cancelledBy: 'ORGANISER' }]), false)
  assert.equal(canReapply('APPROVED', [{ ...unpaid, cancelledAt: at, directPayStatus: 'EXPIRED' }]), false)
  assert.equal(canReapply('APPROVED', [unpaid]), false)
  assert.equal(canReapply('PENDING', []), false)
  assert.equal(canReapply('REJECTED', [{ ...unpaid, cancelledAt: at, cancelledBy: 'ARTIST' }]), false)
})
test('re-applied and approved again: the new active row wins over the old withdrawal', () => {
  const old = { ...unpaid, id: 'old', cancelledAt: '2026-12-21T09:00:00Z', cancelledBy: 'ARTIST' }
  const fresh = { id: 'new', compensationType: 'FREE', createdAt: '2026-12-22T10:00:00Z' }
  assert.equal(gigState('APPROVED', [old, fresh]).kind, 'confirmed')
  assert.equal(gigState('PENDING', [old]).kind, 'other')
})

console.log(`\n${passed} passed`)
