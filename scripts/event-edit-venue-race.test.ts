// Batch 3 part C item 2 (24 Dec 2026) - a date change racing a venue
// payment. PATCH /api/events/[id] checks the venue lock before its
// transaction; applyReapproval then skipped a row paid meanwhile (guard on
// AWAITING_PAYMENT) but the event was still saved with the new date: a paid
// venue on a different date than the event. The payment must win: inside
// the transaction the venue rows are locked and re-read whenever date,
// start, end or venue change, a skipped re-approval throws, nothing is
// saved, no push goes out, and the answer is 409 VENUE_PAID_LOCKED.
// Fails on origin/qa: assertVenueStillUnpaid / assertAllReapproved /
// VenuePaidLockedError do not exist and the route never re-checks.
//   npx tsx scripts/event-edit-venue-race.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// src/lib/prisma.ts throws at import without DATABASE_URL. The pool is lazy
// (every query here goes to the in-memory fake), so nothing connects.
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

type VB = { id: string; eventId: string; status: string; directPayStatus: string | null; onlinePaidAt: Date | null; cancelledBy: null; confirmedAt: Date | null; onlineRefundStatus: null; fromDate: Date; toDate: Date }

const OLD_DATE = new Date('2026-12-30T00:00:00Z')
const NEW_DATE = new Date('2026-12-31T00:00:00Z')

function fakeDb(bookings: VB[]) {
  const state = { event: { id: 'ev1', date: OLD_DATE }, bookings }
  const tx = {
    $queryRaw: async () => [],
    venueBooking: {
      findMany: async ({ where }: any) => state.bookings.filter((b) => b.eventId === where.eventId).map((b) => ({ ...b })),
      updateMany: async ({ where, data }: any) => {
        const hit = state.bookings.filter((b) => b.id === where.id && b.status === where.status && b.directPayStatus === where.directPayStatus)
        for (const b of hit) Object.assign(b, data)
        return { count: hit.length }
      },
    },
    event: {
      update: async ({ data }: any) => {
        Object.assign(state.event, data)
        return { ...state.event, startTime: '19:00', endTime: '22:00' }
      },
    },
  }
  // Like Postgres: a throw inside the callback rolls every write back.
  async function $transaction<T>(fn: (t: typeof tx) => Promise<T>): Promise<T> {
    const snap = structuredClone({ event: state.event, bookings: state.bookings })
    try {
      return await fn(tx)
    } catch (err) {
      state.event = snap.event
      state.bookings.splice(0, state.bookings.length, ...snap.bookings)
      throw err
    }
  }
  return { state, $transaction }
}

const vb = (over: Partial<VB>): VB => ({
  id: 'vb1', eventId: 'ev1', status: 'PENDING', directPayStatus: null, onlinePaidAt: null, cancelledBy: null,
  confirmedAt: null, onlineRefundStatus: null, fromDate: OLD_DATE, toDate: OLD_DATE, ...over,
})

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  const { assertVenueStillUnpaid, assertAllReapproved, applyReapproval, VenuePaidLockedError } = await import('../src/lib/venue-reapproval.server')
  const { venueEditLockState, VENUE_PAID_LOCKED, VENUE_PAID_LOCKED_MESSAGE } = await import('../src/lib/venue-edit-lock')
  const fields = ['date']

  // The route's save, in its order: re-check, save the event, re-approve, count.
  async function save(db: ReturnType<typeof fakeDb>, reapprovalRows: any[]) {
    const pushes: string[] = []
    try {
      await db.$transaction(async (tx) => {
        await assertVenueStillUnpaid(tx, 'ev1', fields)
        const saved = await tx.event.update({ data: { date: NEW_DATE } })
        if (reapprovalRows.length > 0) {
          const done = await applyReapproval(tx, reapprovalRows, { date: saved.date, startTime: saved.startTime, endTime: saved.endTime })
          assertAllReapproved(reapprovalRows, done, fields)
        }
      })
      pushes.push('schedule-change') // only after the commit
      return { status: 200, body: null as any, pushes }
    } catch (err) {
      if (err instanceof VenuePaidLockedError) return { status: 409, body: err.body, pushes }
      throw err
    }
  }
  const reapprovalRow = (b: VB) => ({ ...b, venueId: 'v1', venue: { name: 'Hall', rateType: 'DAILY', hourlyRate: null, dailyRate: 5000, minDurationHours: null, owner: { userId: 'owner1' } } })

  await test('accepted at the check, paid in between: 409, event date and venue booking unchanged, no push', async () => {
    const db = fakeDb([vb({ directPayStatus: 'AWAITING_PAYMENT' })])
    assert.equal(venueEditLockState(db.state.bookings), 'accepted_unpaid')
    const rows = [reapprovalRow(db.state.bookings[0])]
    db.state.bookings[0].directPayStatus = 'PAID_MARKED' // the payment lands before the save
    const r = await save(db, rows)
    assert.equal(r.status, 409)
    assert.deepEqual(r.body, { error: VENUE_PAID_LOCKED_MESSAGE, code: VENUE_PAID_LOCKED, fields })
    assert.deepEqual(db.state.event.date, OLD_DATE)
    assert.equal(db.state.bookings[0].directPayStatus, 'PAID_MARKED')
    assert.deepEqual(r.pushes, [])
  })

  await test('accepted, paid online in between (still AWAITING_PAYMENT + onlinePaidAt): 409, nothing saved', async () => {
    const db = fakeDb([vb({ directPayStatus: 'AWAITING_PAYMENT' })])
    const rows = [reapprovalRow(db.state.bookings[0])]
    db.state.bookings[0].onlinePaidAt = new Date()
    const r = await save(db, rows)
    assert.equal(r.status, 409)
    assert.deepEqual(db.state.event.date, OLD_DATE)
    assert.equal(db.state.bookings[0].directPayStatus, 'AWAITING_PAYMENT', 're-approval rolled back')
  })

  await test('re-approval skips a row (guard): the whole save is refused even if the lock re-read passed', async () => {
    const db = fakeDb([vb({ directPayStatus: 'AWAITING_PAYMENT' })])
    const rows = [reapprovalRow(db.state.bookings[0])]
    db.state.bookings[0].status = 'CANCELLED' // no longer AWAITING_PAYMENT row for the guard
    db.state.bookings[0].directPayStatus = 'EXPIRED'
    const r = await save(db, rows)
    assert.equal(r.status, 409)
    assert.deepEqual(db.state.event.date, OLD_DATE)
  })

  await test('open at the check, owner accepted AND was paid in between: 409, nothing saved', async () => {
    const db = fakeDb([vb({ directPayStatus: null })])
    assert.equal(venueEditLockState(db.state.bookings), 'open') // first check passes, no reapproval rows
    db.state.bookings[0].directPayStatus = 'CONFIRMED'
    const r = await save(db, [])
    assert.equal(r.status, 409)
    assert.deepEqual(db.state.event.date, OLD_DATE)
    assert.deepEqual(r.pushes, [])
  })

  await test('nothing in between: accepted -> saved, booking back to awaiting acceptance; open -> saved', async () => {
    const db = fakeDb([vb({ directPayStatus: 'AWAITING_PAYMENT' })])
    const r = await save(db, [reapprovalRow(db.state.bookings[0])])
    assert.equal(r.status, 200)
    assert.deepEqual(db.state.event.date, NEW_DATE)
    assert.equal(db.state.bookings[0].directPayStatus, null)
    assert.deepEqual(db.state.bookings[0].fromDate, NEW_DATE)
    assert.deepEqual(r.pushes, ['schedule-change'])
    const open = fakeDb([vb({})])
    assert.equal((await save(open, [])).status, 200)
    assert.deepEqual(open.state.event.date, NEW_DATE)
  })

  await test('no schedule field changed: no re-check at all (other fields stay editable on a paid venue)', async () => {
    let queried = false
    const tx = { $queryRaw: async () => { queried = true; return [] }, venueBooking: { findMany: async () => { queried = true; return [vb({ status: 'CONFIRMED' })] } } }
    await assertVenueStillUnpaid(tx, 'ev1', [])
    assert.equal(queried, false)
  })

  await test('route: re-check first inside the transaction, count after re-approval, 409 mapped, pushes after the commit', async () => {
    const src = read('src/app/api/events/[id]/route.ts')
    const tx = src.indexOf('const updated = await prisma.$transaction(')
    const recheck = src.indexOf('await assertVenueStillUnpaid(tx, id, scheduleFields)')
    const save = src.indexOf('await tx.event.update(', tx)
    const apply = src.indexOf('reapprovedIds = await applyReapproval(tx,')
    const count = src.indexOf('assertAllReapproved(reapprovalRows, reapprovedIds, scheduleFields)')
    const end = src.indexOf('\n    return saved\n    })', tx)
    assert.ok(tx > 0 && tx < recheck && recheck < save && save < apply && apply < count && count < end, 'order inside the transaction')
    assert.match(src, /const scheduleFields = changedScheduleFields\(event, \{ date, startTime, endTime, nextVenueId: body\?\.nextVenueId \}\)/)
    assert.match(src, /if \(err instanceof VenuePaidLockedError\) return NextResponse\.json\(err\.body, \{ status: 409 \}\)/)
    const between = src.slice(tx, end)
    assert.doesNotMatch(between, /notify|sendPush/, 'no push inside the transaction')
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
