// B9-14 (23 Dec 2026) - self-tests for src/lib/venue-refund-line.ts. Fails on
// origin/qa (module missing: a cancelled paid venue booking said nothing
// about the ₹7,000 refund).
//   npx tsx scripts/venue-refund-line.test.ts
import assert from 'node:assert/strict'
import { venueRefundState } from '../src/lib/venue-refund-line'

const base = { status: 'CANCELLED', amount: 7000 }
const at = '2026-12-23T10:00:00Z'
assert.deepEqual(venueRefundState({ ...base, onlineRefundStatus: 'PROCESSED', onlineRefundedPaise: 700000, onlineRefundLastTriedAt: at }), { kind: 'refunded', amount: 7000, at: new Date(at) })
assert.deepEqual(venueRefundState({ ...base, onlineRefundStatus: 'PENDING', onlineRefundOwedPaise: 700000 }), { kind: 'inProgress', amount: 7000 })
assert.deepEqual(venueRefundState({ ...base, onlineRefundStatus: 'FAILED', onlineAmountPaise: 700000 }), { kind: 'inProgress', amount: 7000 })
assert.deepEqual(venueRefundState({ ...base, directRefundStatus: 'RECEIVED', refundReceivedAt: at }), { kind: 'refunded', amount: 7000, at: new Date(at) })
assert.deepEqual(venueRefundState({ ...base, directRefundStatus: 'DUE' }), { kind: 'inProgress', amount: 7000 })
assert.equal(venueRefundState({ ...base, directRefundStatus: 'AS_AGREED' }), null)
assert.equal(venueRefundState(base), null, 'nothing paid -> nothing to say')
assert.equal(venueRefundState({ status: 'CONFIRMED', amount: 7000, directRefundStatus: 'DUE' }), null, 'not cancelled')
assert.equal(venueRefundState(null), null)
console.log('ok - venue-refund-line: 9 checks passed')
