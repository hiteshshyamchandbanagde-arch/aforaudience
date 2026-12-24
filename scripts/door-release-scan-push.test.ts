// Batch 3 part C item 1 (24 Dec 2026) - seats released by a door scan tell
// their people. The first scan after the release time writes down EVERY due
// pay-at-door booking of the show (doorReleaseStep -> releaseDueForEvent);
// the cron then finds none, so before this fix those holders and guests
// never got "Your seats were released". Now the step returns the released
// ids and both check-in routes push them after the transaction, leaving out
// the person scanned (and the whole scanned booking when it is re-admitted).
// Fails on origin/qa: the step drops the ids (no releasedIds, no
// doorReleaseNotice, no injectable deps), and the routes never push.
//   npx tsx scripts/door-release-scan-push.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// src/lib/prisma.ts throws at import without DATABASE_URL. The pool is lazy
// (every query here goes to the in-memory fake), so nothing connects.
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

type Row = {
  id: string
  eventId: string
  userId: string
  status: string
  paymentMethod: string
  totalAmount: number
  entryPaidAt: Date | null
  checkedInAt: Date | null
  doorReleasedAt: Date | null
  attendance: string
  createdAt: Date
  seats: Record<string, number>
  guests: { taggedUserId: string; checkedInAt: Date | null }[]
}

const EVENT = { id: 'ev1', title: 'Late Show', date: new Date('2026-12-24T00:00:00Z'), startTime: '19:00', doorReleaseExtraMin: 0 }
// 19:00 IST = 13:30Z; the release is due from 13:00Z. Scan at 14:00Z.
const NOW = new Date('2026-12-24T14:00:00Z')

function matchValue(v: unknown, cond: any): boolean {
  if (cond === null) return v === null
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    if ('in' in cond) return cond.in.includes(v)
    if ('gt' in cond) return (v as number) > cond.gt
    if ('not' in cond) return cond.not === null ? v !== null : v !== cond.not
    return true // nested relation filters (event date) are not modelled
  }
  return v === cond
}

function fakeClient(rows: Row[]) {
  const matches = (r: Row, where: any) =>
    Object.entries(where).every(([k, c]) => {
      if (k === 'event') return true
      if (k === 'companionTags') return !r.guests.some((g) => g.checkedInAt) // none: checked-in accepted guest
      return matchValue((r as any)[k], c)
    })
  const shape = (r: Row) => ({
    ...r,
    companionTags: r.guests.map((g) => ({ ...g })),
    bookingSeats: [],
    _count: { plusOnes: 0 },
    event: EVENT,
  })
  return {
    $queryRaw: async () => [],
    event: {
      findUnique: async () => ({ totalSeats: 10, venueId: null, venue: null, ticketTiers: [] }),
    },
    booking: {
      findMany: async ({ where }: any) => {
        if (where.id && typeof where.id === 'object' && 'not' in where.id) return [] // seats held by others: none
        return rows.filter((r) => matches(r, where)).map(shape)
      },
      findUnique: async ({ where }: any) => {
        const r = rows.find((x) => x.id === where.id)
        return r ? shape(r) : null
      },
      updateMany: async ({ where, data }: any) => {
        const hit = rows.filter((r) => matches(r, where))
        for (const r of hit) Object.assign(r, data)
        return { count: hit.length }
      },
    },
  }
}

function booking(id: string, userId: string, guestId: string): Row {
  return {
    id, eventId: EVENT.id, userId, status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', totalAmount: 500,
    entryPaidAt: null, checkedInAt: null, doorReleasedAt: null, attendance: 'RESERVED',
    createdAt: new Date('2026-12-20T10:00:00Z'), seats: { General: 2 },
    guests: [{ taggedUserId: guestId, checkedInAt: null }],
  }
}

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  const mod = await import('../src/lib/door-release.server')
  const { doorReleaseStep, doorReleaseNotice, sendDoorReleasedPushes, doorReleasePass } = mod

  async function scanThenCron(confirmPaid: boolean, scannedUser: (a: Row) => string) {
    const rows = [booking('A', 'holderA', 'guestA'), booking('B', 'holderB', 'guestB')]
    const client = fakeClient(rows)
    const pushed: string[] = []
    const deps = { client, send: async (userId: string) => { pushed.push(userId) } }
    const step = await doorReleaseStep(client, EVENT.id, 'A', confirmPaid, NOW)
    // the route then records the payment and checks the person in
    if (step.kind === 'readmitted') Object.assign(rows[0], { entryPaidAt: NOW, checkedInAt: NOW })
    const notice = doorReleaseNotice(step, { bookingId: 'A', userId: scannedUser(rows[0]) })
    await sendDoorReleasedPushes(notice.ids, notice.skip, deps)
    const afterScan = [...pushed]
    const cron = await doorReleasePass(new Date(NOW.getTime() + 15 * 60_000), 200, deps)
    return { step, afterScan, cron, pushed, rows }
  }

  await test('buyer scan, re-admitted after payment: B holder and guest pushed once, A nobody; cron pushes nobody', async () => {
    const r = await scanThenCron(true, (a) => a.userId)
    assert.equal(r.step.kind, 'readmitted')
    assert.deepEqual([...r.step.releasedIds].sort(), ['A', 'B'])
    assert.deepEqual(r.afterScan.sort(), ['guestB', 'holderB'])
    assert.deepEqual(r.cron, { released: 0, pushes: 0 })
    assert.deepEqual(r.pushed.sort(), ['guestB', 'holderB'], 'no second push')
    assert.equal(r.rows[0].doorReleasedAt, null, 'A re-claimed its seats')
    assert.equal(r.rows[0].attendance, 'RESERVED')
    assert.ok(r.rows[1].doorReleasedAt, 'B written down')
  })

  await test('buyer scan, not paid yet (409): the scanned holder is not pushed; A guest and B people are', async () => {
    const r = await scanThenCron(false, (a) => a.userId)
    assert.equal(r.step.kind, 'released')
    assert.deepEqual(r.afterScan.sort(), ['guestA', 'guestB', 'holderB'])
    assert.deepEqual(r.cron, { released: 0, pushes: 0 })
    assert.equal(r.pushed.length, 3)
  })

  await test('guest scan, re-admitted: nobody of booking A pushed, B once', async () => {
    const r = await scanThenCron(true, (a) => a.guests[0].taggedUserId)
    assert.deepEqual(r.afterScan.sort(), ['guestB', 'holderB'])
    assert.deepEqual(r.cron, { released: 0, pushes: 0 })
  })

  await test('nothing due: the step releases nothing and nobody is pushed', async () => {
    const rows = [booking('A', 'holderA', 'guestA'), booking('B', 'holderB', 'guestB')]
    const client = fakeClient(rows)
    const early = new Date('2026-12-24T12:00:00Z')
    const step = await doorReleaseStep(client, EVENT.id, 'A', false, early)
    assert.deepEqual(step, { kind: 'none', releasedIds: [] })
    assert.deepEqual(doorReleaseNotice(step, { bookingId: 'A', userId: 'holderA' }).ids, [])
  })

  await test('routes push after the transaction (a rollback pushes nothing), with the scanned person', async () => {
    const main = read('src/app/api/events/[id]/checkin/route.ts')
    const comp = read('src/app/api/events/[id]/checkin/companion/route.ts')
    const after = (src: string, txVar: string) => {
      const tx = src.indexOf(`const ${txVar} = await prisma.$transaction(`)
      assert.ok(tx > 0, txVar)
      const indent = tx - src.lastIndexOf('\n', tx) - 1
      const end = src.indexOf(`\n${' '.repeat(indent)}})\n`, tx) // the transaction callback closes here
      const rest = src.slice(end)
      const notice = rest.indexOf(`doorReleaseNotice(${txVar}.rel`)
      assert.ok(notice > 0, `${txVar}: doorReleaseNotice after the transaction`)
      assert.ok(rest.indexOf('notifyDoorReleased(notice.ids, notice.skip)') > notice, `${txVar}: notifyDoorReleased`)
      assert.ok(notice < rest.indexOf('return '), `${txVar}: pushed before any answer`)
      return rest.slice(notice, notice + 160)
    }
    assert.match(after(main, 'result'), /tag\.taggedUserId/)
    assert.match(after(main, 'door'), /booking\.userId/)
    assert.match(after(comp, 'res'), /tag\.taggedUserId/)
    // never inside a transaction callback
    for (const src of [main, comp]) {
      for (const m of src.matchAll(/prisma\.\$transaction\(async[\s\S]*?\n {4,6}\}\)\n/g)) {
        assert.doesNotMatch(m[0], /notifyDoorReleased/)
      }
    }
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
