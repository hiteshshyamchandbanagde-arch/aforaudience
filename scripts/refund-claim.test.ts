// B4 part 2 (23 Dec 2026) - a full refund (schedule_changed / venue_changed)
// tapped twice refunds once. src/lib/refund-claim.ts.
//   npx tsx scripts/refund-claim.test.ts
import assert from 'node:assert/strict'
import { claimConfirmedBooking, type ClaimDb } from '../src/lib/refund-claim'

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

// In-memory row store with an atomic conditional update (what Postgres
// gives updateMany ... WHERE status = 'CONFIRMED').
function fakeDb(status: string): ClaimDb & { row: Record<string, unknown> } {
  const row: Record<string, unknown> = { id: 'b1', status }
  return {
    row,
    booking: {
      updateMany: async ({ where, data }) => {
        await new Promise((r) => setTimeout(r, Math.random() * 5))
        if (row.id !== where.id || row.status !== where.status) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
    },
  }
}

async function tapRefund(db: ClaimDb, refunds: string[]) {
  if (!(await claimConfirmedBooking(db, 'b1', { status: 'REFUNDED', refundAmount: 520 }))) return 'already'
  refunds.push('b1')
  return 'refunded'
}

;(async () => {
  await test('two taps at once: exactly one refund', async () => {
    for (let i = 0; i < 20; i++) {
      const db = fakeDb('CONFIRMED')
      const refunds: string[] = []
      const r = await Promise.all([tapRefund(db, refunds), tapRefund(db, refunds)])
      assert.deepEqual(r.sort(), ['already', 'refunded'])
      assert.equal(refunds.length, 1)
      assert.equal(db.row.status, 'REFUNDED')
    }
  })

  await test('a tap after the refund: no second refund', async () => {
    const db = fakeDb('CONFIRMED')
    const refunds: string[] = []
    assert.equal(await tapRefund(db, refunds), 'refunded')
    assert.equal(await tapRefund(db, refunds), 'already')
    assert.equal(refunds.length, 1)
  })

  await test('not CONFIRMED (cancelled, refunded): never claimed', async () => {
    for (const s of ['CANCELLED', 'REFUNDED', 'PENDING']) {
      const refunds: string[] = []
      assert.equal(await tapRefund(fakeDb(s), refunds), 'already', s)
      assert.equal(refunds.length, 0)
    }
  })

  console.log(`\n${passed} passed.`)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
