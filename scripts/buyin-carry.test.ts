// B8 (23 Dec 2026) - self-tests for src/lib/buyin-carry.ts: a buy-in paid
// online counts when the artist comes back to the same show (rule 1 credit,
// rule 3 approval, rule 5/6 refunds after a carry, rule 8 counted once).
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes.
//
//   npx tsx scripts/buyin-carry.test.ts
import assert from 'node:assert/strict'
import {
  carryApproval,
  carryChain,
  carryCredit,
  carryDuePaise,
  carryRefundQualifies,
  carryRefundTargets,
  heldOnlinePaise,
  buyInSpendRupees,
  carryApplyNotice,
  carryApprovedPush,
  carryCardLine,
  carryOrganiserLine,
  type CarryRow,
} from '../src/lib/buyin-carry'

let n = 0
const ok = (name: string, fn: () => void) => { fn(); n++; void name }

const row = (o: Partial<CarryRow> & { id: string }): CarryRow => ({
  createdAt: '2026-12-20T10:00:00Z',
  cancelledAt: null,
  cancelledBy: null,
  compensationType: 'BUY_IN',
  onlinePaymentId: null,
  onlineAmountPaise: null,
  onlinePaidAt: null,
  onlineRefundStatus: null,
  onlineRefundOwedPaise: null,
  buyInCarriedFromId: null,
  ...o,
})
// A: paid ₹99 online on 23 Dec, withdrew 4 days before (no refund).
const A = row({ id: 'A', cancelledAt: '2026-12-24T10:00:00Z', cancelledBy: 'ARTIST', onlinePaymentId: 'pay_A', onlineAmountPaise: 9900, onlinePaidAt: '2026-12-23T09:00:00Z' })

// ---- Rule 1: the credit -------------------------------------------------
ok('the phone case: withdrawn, no refund -> ₹99 credit from A', () => {
  const c = carryCredit([A])
  assert.deepEqual(c, { sourceId: 'A', creditPaise: 9900, paidAt: new Date('2026-12-23T09:00:00Z') })
})
ok('no rows / nothing cancelled -> no credit', () => {
  assert.equal(carryCredit([]), null)
  assert.equal(carryCredit([row({ id: 'X', onlinePaymentId: 'p', onlineAmountPaise: 9900 })]), null)
})
ok('an active row exists -> no credit (cannot carry into a second slot)', () => {
  assert.equal(carryCredit([A, row({ id: 'B', buyInCarriedFromId: null })]), null)
})
ok('cancelled by the organiser -> no credit', () => {
  assert.equal(carryCredit([{ ...A, cancelledBy: 'ORGANISER' }]), null)
})
ok('refunded / pending / failed / owed -> no credit', () => {
  for (const s of ['PROCESSED', 'PENDING', 'FAILED']) assert.equal(carryCredit([{ ...A, onlineRefundStatus: s }]), null, s)
  assert.equal(carryCredit([{ ...A, onlineRefundOwedPaise: 9900 }]), null)
})
ok('cash / UPI record (no online payment) -> no credit', () => {
  assert.equal(carryCredit([{ ...A, onlinePaymentId: null, onlineAmountPaise: null }]), null)
  assert.equal(carryCredit([{ ...A, onlinePaymentId: null, onlineAmountPaise: 9900 }]), null)
})
ok('only the LATEST cancelled row counts', () => {
  const older = { ...A, id: 'old', cancelledAt: '2026-12-10T10:00:00Z' }
  const cash = row({ id: 'cash', cancelledAt: '2026-12-24T12:00:00Z', cancelledBy: 'ARTIST' })
  assert.equal(carryCredit([older, cash]), null)
})
ok('already carried -> no second use', () => {
  const B = row({ id: 'B', cancelledAt: '2026-12-25T10:00:00Z', cancelledBy: 'ORGANISER', buyInCarriedFromId: 'A' })
  assert.equal(carryCredit([A, B]), null)
})
ok('carried row whose difference expired unpaid -> the credit still counts; organiser-cancelled -> none', () => {
  const B = row({ id: 'B', cancelledAt: '2026-12-26T10:00:00Z', cancelledBy: null, buyInCarriedFromId: 'A' })
  assert.equal(carryCredit([A, B])?.sourceId, 'B')
  assert.equal(carryCredit([A, B])?.creditPaise, 9900)
  assert.equal(carryCredit([A, { ...B, cancelledBy: 'ORGANISER' }]), null)
})
ok('a fee (PAID) row never makes a credit', () => {
  assert.equal(carryCredit([{ ...A, compensationType: 'PAID' }]), null)
})
ok('chain: third return points at the second row, credit = A + B difference', () => {
  const B = row({ id: 'B', createdAt: '2026-12-24T11:00:00Z', cancelledAt: '2026-12-25T10:00:00Z', cancelledBy: 'ARTIST', buyInCarriedFromId: 'A', onlinePaymentId: 'pay_B', onlineAmountPaise: 2000, onlinePaidAt: '2026-12-24T12:00:00Z' })
  const c = carryCredit([A, B])
  assert.equal(c?.sourceId, 'B')
  assert.equal(c?.creditPaise, 11900)
  assert.deepEqual(c?.paidAt, new Date('2026-12-23T09:00:00Z'))
  // B carried with no own payment -> still A's ₹99.
  assert.equal(carryCredit([A, { ...B, onlinePaymentId: null, onlineAmountPaise: null }])?.creditPaise, 9900)
  assert.deepEqual(carryChain([A, B], 'B').map((r) => r.id), ['B', 'A'])
})
ok('chain loop never hangs', () => {
  const X = row({ id: 'X', buyInCarriedFromId: 'Y' })
  const Y = row({ id: 'Y', buyInCarriedFromId: 'X' })
  assert.equal(carryChain([X, Y], 'X').length, 2)
})

// ---- Rule 3: approval ---------------------------------------------------
const now = new Date('2026-12-24T13:00:00Z')
ok('credit == price -> CONFIRMED at once, no expiry, source set', () => {
  const a = carryApproval({ compensationType: 'BUY_IN', buyInAmount: 99, credit: carryCredit([A]), now })
  assert.equal(a.mode, 'covered')
  if (a.mode !== 'covered') return
  assert.deepEqual(a.data, { buyInCarriedFromId: 'A', paymentMethod: 'DIRECT', directPayStatus: 'CONFIRMED', confirmedAt: now, expiresAt: null })
})
ok('credit > price -> confirmed, no money back', () => {
  const a = carryApproval({ compensationType: 'BUY_IN', buyInAmount: 50, credit: carryCredit([A]), now })
  assert.equal(a.mode, 'covered')
})
ok('credit < price -> pay only the difference', () => {
  const a = carryApproval({ compensationType: 'BUY_IN', buyInAmount: 149, credit: carryCredit([A]), now })
  assert.equal(a.mode, 'difference')
  if (a.mode !== 'difference') return
  assert.equal(a.duePaise, 5000)
  assert.deepEqual(a.data, { buyInCarriedFromId: 'A' })
})
ok('no credit, or not a buy-in -> nothing changes', () => {
  assert.equal(carryApproval({ compensationType: 'BUY_IN', buyInAmount: 99, credit: null }).mode, 'none')
  assert.equal(carryApproval({ compensationType: 'FREE', buyInAmount: null, credit: carryCredit([A]) }).mode, 'none')
  assert.equal(carryApproval({ compensationType: 'PAID', buyInAmount: 99, credit: carryCredit([A]) }).mode, 'none')
})
ok('due paise', () => {
  assert.equal(carryDuePaise(9900, 9900), 0)
  assert.equal(carryDuePaise(9900, 12000), 0)
  assert.equal(carryDuePaise(14900, 9900), 5000)
  assert.equal(carryDuePaise(9900, null), 9900)
})

// ---- Rule 4: rejected / never approved -----------------------------------
ok('rejected or never approved: no row created, the credit is still there', () => {
  assert.equal(carryCredit([A])?.creditPaise, 9900)
})

// ---- Rule 5: refunds after a carry ----------------------------------------
const show = new Date('2027-01-20T14:30:00Z')
ok('event cancelled / organiser removed -> chain refunded', () => {
  assert.equal(carryRefundQualifies({ trigger: 'event_cancelled', cancelledBy: null }), true)
  assert.equal(carryRefundQualifies({ trigger: 'event_cancelled', cancelledBy: 'ORGANISER' }), true)
  assert.equal(carryRefundQualifies({ trigger: 'organiser_cancelled' }), true)
})
ok('event cancelled after the carried row was withdrawn by the artist -> no (withdraw outcome stands)', () => {
  assert.equal(carryRefundQualifies({ trigger: 'event_cancelled', cancelledBy: 'ARTIST' }), false)
})
ok('artist withdraws again 7+ days before -> full; under 7 -> none', () => {
  assert.equal(carryRefundQualifies({ trigger: 'artist_withdrew', eventDate: show, now: new Date('2027-01-10T10:00:00Z') }), true)
  assert.equal(carryRefundQualifies({ trigger: 'artist_withdrew', eventDate: show, now: new Date('2027-01-17T10:00:00Z') }), false)
})
ok('late capture / slot conflict never touch the chain', () => {
  assert.equal(carryRefundQualifies({ trigger: 'captured_after_cancel' }), false)
  assert.equal(carryRefundQualifies({ trigger: 'slot_conflict' }), false)
})
ok('targets = every earlier row still holding money, each once', () => {
  const B = row({ id: 'B', cancelledAt: '2026-12-25T10:00:00Z', cancelledBy: 'ARTIST', buyInCarriedFromId: 'A', onlinePaymentId: 'pay_B', onlineAmountPaise: 2000 })
  const C = row({ id: 'C', buyInCarriedFromId: 'B' })
  assert.deepEqual(carryRefundTargets([A, B, C], 'C'), ['B', 'A'])
  assert.deepEqual(carryRefundTargets([A, { ...B, onlineRefundStatus: 'PENDING' }, C], 'C'), ['A'])
  assert.deepEqual(carryRefundTargets([{ ...A, onlineRefundStatus: 'PROCESSED' }, B, C], 'C'), ['B'])
  assert.deepEqual(carryRefundTargets([A], 'A'), [])
  // A row with no carry: nothing extra (today's behaviour unchanged).
  assert.deepEqual(carryRefundTargets([A, row({ id: 'Z' })], 'Z'), [])
})

// ---- Rule 6: no double refund, one credit use -------------------------------
ok('second pass after the refunds are claimed -> no targets', () => {
  const C = row({ id: 'C', buyInCarriedFromId: 'A' })
  assert.deepEqual(carryRefundTargets([{ ...A, onlineRefundStatus: 'PENDING' }, C], 'C'), [])
  assert.deepEqual(carryRefundTargets([{ ...A, onlineRefundStatus: 'FAILED', onlineRefundOwedPaise: 9900 }, C], 'C'), [])
})
ok('two approvals: once one row carries A the credit is gone for the other', () => {
  const B = row({ id: 'B', buyInCarriedFromId: 'A' })
  assert.equal(carryCredit([A, B]), null)
})

// ---- Rule 8: counted once ---------------------------------------------------
ok('held online money counts each payment once', () => {
  const B = row({ id: 'B', buyInCarriedFromId: 'A', directPayStatus: 'CONFIRMED' } as any)
  assert.equal(heldOnlinePaise([A, B]), 9900)
  const B2 = { ...B, onlinePaymentId: 'pay_B', onlineAmountPaise: 5000 }
  assert.equal(heldOnlinePaise([A, B2]), 14900)
  assert.equal(heldOnlinePaise([{ ...A, onlineRefundStatus: 'PROCESSED' }, B2]), 5000)
})
ok('artist spend total counts a carried payment once', () => {
  const rows = [
    { id: 'A', compensationType: 'BUY_IN', buyInAmount: 99, buyInCarriedFromId: null },
    { id: 'B', compensationType: 'BUY_IN', buyInAmount: 99, buyInCarriedFromId: 'A' },
    { id: 'F', compensationType: 'PAID', buyInAmount: null, buyInCarriedFromId: null },
  ]
  assert.equal(buyInSpendRupees(rows), 99)
  assert.equal(buyInSpendRupees(rows.slice(0, 1)), 99)
  assert.equal(buyInSpendRupees([rows[0], { ...rows[1], buyInCarriedFromId: null }]), 198)
})

// ---- Rule 7: texts ---------------------------------------------------------
ok('texts say the real amount and date', () => {
  const paid = '2026-12-23T09:00:00Z'
  assert.equal(carryApplyNotice(9900), "You already paid ₹99 for this show. If you're approved, it counts and you won't pay again.")
  assert.deepEqual(carryApprovedPush('Open Mic', 9900, paid), { title: "You're in the lineup!", body: "You're in the lineup. Your ₹99 from 23 Dec counts." })
  assert.match(carryApprovedPush('Open Mic', 9900, paid, 5000).body, /pay the remaining ₹50/)
  assert.equal(carryCardLine(9900, paid), 'Buy-in ₹99, paid 23 Dec')
  assert.equal(carryOrganiserLine(9900, paid), 'Already paid ₹99 on 23 Dec')
  // 23 Dec 20:00 UTC is 24 Dec in India.
  assert.equal(carryCardLine(9900, '2026-12-23T20:00:00Z'), 'Buy-in ₹99, paid 24 Dec')
})

console.log(`buyin-carry: ${n} checks passed`)
