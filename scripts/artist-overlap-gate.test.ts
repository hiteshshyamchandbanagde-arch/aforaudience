// Batch 4 part B item 2 (25 Dec 2026) - the overlap gate on the server.
// (1) checkArtistOverlap / assertNoArtistOverlap / planOverlapAsk against an
//     in-memory DB: blocked = 409 body and nothing written; approved = pass.
// (2) Two approvals at the same moment for the same artist on two
//     overlapping shows: the per-artist lock makes the second see the
//     first's row, so only one passes.
// (3) Wiring: all five places that create a Performance call the gate
//     before their first write and again inside their transaction; the
//     payment routes all need an existing Performance row.
// Fails on origin/qa: src/lib/artist-overlap.server.ts does not exist.
//   npx tsx scripts/artist-overlap-gate.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const D = new Date('2027-01-30T00:00:00.000Z')
const ist = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(Date.UTC(2027, 0, 30, h, m) - 330 * 60_000)
}

type Ev = { id: string; title: string; date: Date; startTime: string; endTime: string; status: string; organiserId: string; organiser: { userId: string }; venue: null }
type Perf = { id: string; eventId: string; artistId: string; cancelledAt: Date | null }
type Req = { id: string; artistId: string; newEventId: string; blockingEventId: string; blockingPerformanceId: string; status: string; leaveAt: Date; arriveAt: Date; expiresAt: Date; createdAt: Date }

function fakeDb(events: Ev[], perfs: Perf[], reqs: Req[] = []) {
  const state = { events, perfs, reqs, writes: 0 }
  const locks = new Map<string, Promise<void>>()
  const withEvent = (p: Perf) => ({ ...p, event: state.events.find((e) => e.id === p.eventId)! })
  const db = {
    event: { findUnique: async ({ where }: any) => state.events.find((e) => e.id === where.id) ?? null },
    performance: {
      findMany: async ({ where }: any) =>
        state.perfs
          .filter((p) => p.artistId === where.artistId && p.cancelledAt === null && p.eventId !== where.eventId.not)
          .map(withEvent)
          .filter((p) => !where.event.status.notIn.includes(p.event.status)),
      create: async ({ data }: any) => {
        state.writes++
        const row = { id: `perf${state.perfs.length + 1}`, cancelledAt: null, ...data }
        state.perfs.push(row)
        return row
      },
    },
    artistOverlapRequest: {
      findMany: async ({ where }: any) => state.reqs.filter((r) => r.artistId === where.artistId && r.newEventId === where.newEventId),
      updateMany: async ({ where, data }: any) => {
        for (const r of state.reqs) if (r.artistId === where.artistId && r.newEventId === where.newEventId && r.blockingPerformanceId === where.blockingPerformanceId && r.status === where.status) Object.assign(r, data)
        return { count: 0 }
      },
      create: async ({ data }: any) => {
        state.writes++
        const row = { id: `req${state.reqs.length + 1}`, createdAt: new Date(), ...data }
        state.reqs.push(row)
        return row
      },
    },
  }
  // Like Postgres: pg_advisory_xact_lock holds until the transaction ends.
  async function $transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const held: Array<() => void> = []
    const tx = {
      ...db,
      $executeRaw: async (_s: TemplateStringsArray, key: string) => {
        const prev = locks.get(key) ?? Promise.resolve()
        let release!: () => void
        const mine = new Promise<void>((r) => (release = r))
        locks.set(key, prev.then(() => mine))
        await prev
        held.push(release)
      },
    }
    try {
      return await fn(tx)
    } finally {
      held.forEach((r) => r())
    }
  }
  return { state, db, $transaction }
}

const ev = (id: string, startTime: string, endTime: string, organiserId = `org-${id}`): Ev => ({
  id, title: `Show ${id}`, date: D, startTime, endTime, status: 'APPROVED', organiserId, organiser: { userId: `u-${organiserId}` }, venue: null,
})

async function main() {
  const S = await import('../src/lib/artist-overlap.server')
  const now = ist('10:00')

  await test('no other show: the gate passes and the apply step plans nothing', async () => {
    const { db } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [])
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: true })
    assert.equal(await S.planOverlapAsk(db, 'art', 'b', undefined, now), null)
  })

  await test('blocked: checkArtistOverlap fails, assertNoArtistOverlap throws before the create, nothing written', async () => {
    const { db, state, $transaction } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'p1', eventId: 'a', artistId: 'art', cancelledAt: null }])
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: false, code: 'ARTIST_OVERLAP', missing: ['p1'] })
    await assert.rejects(
      $transaction(async (tx) => {
        await S.assertNoArtistOverlap(tx, 'art', 'b', now)
        await tx.performance.create({ data: { eventId: 'b', artistId: 'art' } })
      }),
      (e: unknown) => S.isArtistOverlapError(e)
    )
    assert.equal(state.writes, 0)
    assert.deepEqual(S.overlapConflictBody('x'), { error: 'x', code: 'ARTIST_OVERLAP' })
  })

  await test('a cancelled first show, or one on a cancelled event, no longer blocks', async () => {
    const cancelledEv = { ...ev('a', '18:00', '20:00'), status: 'CANCELLED' }
    const { db } = fakeDb([cancelledEv, ev('b', '19:00', '21:00')], [{ id: 'p1', eventId: 'a', artistId: 'art', cancelledAt: null }])
    assert.equal((await S.checkArtistOverlap(db, 'art', 'b', now)).ok, true)
    const f2 = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'p1', eventId: 'a', artistId: 'art', cancelledAt: new Date() }])
    assert.equal((await S.checkArtistOverlap(f2.db, 'art', 'b', now)).ok, true)
  })

  await test('apply step: no times -> 409 ARTIST_OVERLAP_TIMES with the artist\'s own shows; bad times -> 400; good -> one request each', async () => {
    const { db, state, $transaction } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'p1', eventId: 'a', artistId: 'art', cancelledAt: null }])
    const open = (await S.planOverlapAsk(db, 'art', 'b', undefined, now)) as any
    assert.equal(open.status, 409)
    assert.equal(open.body.code, 'ARTIST_OVERLAP_TIMES')
    assert.equal(open.body.shows[0].title, 'Show a')
    assert.equal(open.body.newShow.title, 'Show b')
    const bad = (await S.planOverlapAsk(db, 'art', 'b', { p1: { leave: '20:30', arrive: '20:45' } }, now)) as any
    assert.equal(bad.status, 400)
    assert.equal(bad.body.code, 'OVERLAP_TIMES_INVALID')
    assert.equal(state.writes, 0)
    const ok = (await S.planOverlapAsk(db, 'art', 'b', { p1: { leave: '19:45', arrive: '20:15' } }, now)) as any
    assert.equal(ok.asks.length, 1)
    assert.equal(ok.asks[0].expiresAt.getTime(), ist('18:00').getTime())
    await $transaction((tx) => S.createOverlapRequests(tx, 'art', 'b', ok.asks))
    assert.equal(state.reqs.length, 1)
    assert.equal(state.reqs[0].status, 'PENDING')
    // still blocked while pending
    assert.equal((await S.checkArtistOverlap(db, 'art', 'b', now)).ok, false)
    // asking again replaces the open one (one PENDING per pair)
    await $transaction((tx) => S.createOverlapRequests(tx, 'art', 'b', ok.asks))
    assert.deepEqual(state.reqs.map((r) => r.status), ['WITHDRAWN', 'PENDING'])
  })

  await test('after a no, the same times are refused; approved times let the gate pass', async () => {
    const r: Req = { id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'p1', status: 'DECLINED', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('18:00'), createdAt: ist('09:00') }
    const { db } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'p1', eventId: 'a', artistId: 'art', cancelledAt: null }], [r])
    const same = (await S.planOverlapAsk(db, 'art', 'b', { p1: { leave: '19:45', arrive: '20:15' } }, now)) as any
    assert.equal(same.body.code, 'OVERLAP_SAME_TIMES')
    r.status = 'APPROVED'
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: true })
    assert.equal(await S.planOverlapAsk(db, 'art', 'b', undefined, now), null)
    // asking again with new times after a yes: planned anyway (the yes stops counting)
    const again = (await S.planOverlapAsk(db, 'art', 'b', { p1: { leave: '19:40', arrive: '20:10' } }, now, { force: true })) as any
    assert.equal(again.asks.length, 1)
    const artistRoute = read('src/app/api/artist-overlap/route.ts')
    assert.match(artistRoute, /planOverlapAsk\(prisma, me\.artist\.id, eventId, overlapTimes, now, \{ force: true \}\)/)
    assert.match(artistRoute, /if \(yesVoided && event\)/)
  })

  await test('two approvals at the same moment (two overlapping new shows, same artist): only one passes', async () => {
    const { state, $transaction } = fakeDb([ev('b', '19:00', '21:00'), ev('c', '20:00', '22:00')], [])
    const approve = (eventId: string) =>
      $transaction(async (tx) => {
        await S.assertNoArtistOverlap(tx, 'art', eventId, now)
        await new Promise((r) => setTimeout(r, 5))
        return tx.performance.create({ data: { eventId, artistId: 'art' } })
      }).then(() => 'ok', (e) => (S.isArtistOverlapError(e) ? '409' : 'err'))
    const results = await Promise.all([approve('b'), approve('c')])
    assert.deepEqual(results.sort(), ['409', 'ok'])
    assert.equal(state.perfs.length, 1)
  })

  await test('answer: only the blocking show\'s organiser or an admin; after the deadline 409; pushes never name the other show', async () => {
    const row: any = {
      id: 'r1', status: 'PENDING', expiresAt: ist('18:00'),
      blockingEvent: { title: 'SECRET A', organiser: { userId: 'uA' } },
      newEvent: { id: 'b', title: 'Show b', organiser: { userId: 'uB' } },
      artist: { userId: 'uArt', user: { displayName: 'Asha', name: null } },
    }
    const db = {
      artistOverlapRequest: {
        findUnique: async () => row,
        updateMany: async ({ where, data }: any) => {
          if (row.status !== where.status || !(row.expiresAt > where.expiresAt.gt)) return { count: 0 }
          Object.assign(row, data)
          return { count: 1 }
        },
      },
    }
    assert.deepEqual(await S.decideOverlapRequest(db, 'r1', { id: 'uB', role: 'ORGANISER' }, 'APPROVE', now), { ok: false, status: 403, error: 'Only the organiser of that show can answer.' })
    const late = await S.decideOverlapRequest(db, 'r1', { id: 'uA', role: 'ORGANISER' }, 'APPROVE', ist('18:30'))
    assert.deepEqual(late, { ok: false, status: 409, error: 'The time to answer has passed.' })
    const yes = (await S.decideOverlapRequest(db, 'r1', { id: 'uA', role: 'ORGANISER' }, 'APPROVE', now)) as any
    assert.equal(yes.status, 'APPROVED')
    assert.equal(row.decidedByUserId, 'uA')
    assert.deepEqual(yes.pushes.map((p: any) => p.userId), ['uArt', 'uB'])
    assert.ok(!JSON.stringify(yes.pushes).includes('SECRET A'))
    const again = await S.decideOverlapRequest(db, 'r1', { id: 'admin', role: 'ADMIN' }, 'DECLINE', now)
    assert.deepEqual(again, { ok: false, status: 409, error: 'This request was already answered.' })
    const src = read('src/app/api/artist-overlap/[id]/route.ts')
    assert.match(src, /return NextResponse\.json\(\{ status: result\.status \}\)/)
  })

  await test('same organiser: one confirm stores their yes on their own blocking show only', async () => {
    let seen: any = null
    const db = { artistOverlapRequest: { updateMany: async (a: any) => ((seen = a), { count: 1 }) } }
    assert.equal(await S.approveOwnOverlapRequests(db, 'orgX', 'art', 'b', 'uX', now), 1)
    assert.deepEqual(seen.where, { artistId: 'art', newEventId: 'b', status: 'PENDING', blockingEvent: { organiserId: 'orgX' } }) // B2 item 5: also after expiry
    assert.equal(seen.data.status, 'APPROVED')
    assert.match(read('src/app/api/applications/[id]/route.ts'), /if \(confirmOverlap === true\) \{\n\s+await approveOwnOverlapRequests\(prisma, application\.event\.organiserId/)
  })

  await test('first show cancelled or left: open requests close (WITHDRAWN); event cancel closes both sides', async () => {
    const calls: any[] = []
    const db = { artistOverlapRequest: { updateMany: async (a: any) => (calls.push(a), { count: 2 }) } }
    assert.equal(await S.closeOpenOverlapRequests(db, { blockingPerformanceId: 'p1' }, now), 2)
    await S.closeOpenOverlapRequests(db, { eventId: 'a' }, now)
    assert.deepEqual(calls[0].where, { status: 'PENDING', blockingPerformanceId: 'p1' })
    assert.deepEqual(calls[1].where, { status: 'PENDING', OR: [{ blockingEventId: 'a' }, { newEventId: 'a' }] })
    assert.equal(calls[0].data.status, 'WITHDRAWN')
    assert.match(read('src/lib/event-cancel.server.ts'), /await closeOpenOverlapRequests\(tx, \{ eventId: id \}, now\)/)
    const cancel = read('src/app/api/performances/[id]/cancel/route.ts')
    assert.equal(cancel.match(/closeOpenOverlapRequests\(prisma, \{ blockingPerformanceId: performance\.id \}/g)?.length, 3) // Batch 4 C: the leave inside the change offer closes them too
  })

  await test('no-answer pass: one push to the artist and the new organiser, once (claim on noAnswerPushAt)', async () => {
    const rows: any[] = [{ id: 'r1', noAnswerPushAt: null, newEvent: { id: 'b', title: 'Show b', organiser: { userId: 'uB' } }, artist: { userId: 'uArt' } }]
    const db = {
      artistOverlapRequest: {
        findMany: async () => rows.filter((r) => r.noAnswerPushAt === null),
        updateMany: async ({ where, data }: any) => {
          const r = rows.find((x) => x.id === where.id && x.noAnswerPushAt === null)
          if (!r) return { count: 0 }
          Object.assign(r, data)
          return { count: 1 }
        },
      },
    }
    const sent: string[] = []
    const send = async (u: string) => void sent.push(u)
    assert.equal(await S.overlapNoAnswerPass(db, send, now, 200), 1)
    assert.equal(await S.overlapNoAnswerPass(db, send, now, 200), 0)
    assert.deepEqual(sent, ['uArt', 'uB'])
    assert.match(read('src/app/api/cron/post-show-rating-prompts/route.ts'), /overlapNoAnswer = await overlapNoAnswerPass\(prisma, sendPushToUser, now, CRON_BATCH\)/)
  })

  await test('organiser views: B never gets A\'s show title, id or organiser, A never gets B\'s; both see both times', async () => {
    const row: any = {
      id: 'req-1', artistId: 'art', blockingPerformanceId: 'perf-A', status: 'PENDING', expiresAt: ist('18:00'), leaveAt: ist('19:45'), arriveAt: ist('20:15'), createdAt: ist('09:00'),
      newEvent: { id: 'event-B-id', organiserId: 'org-B-id', title: 'B Title Secret', date: D, startTime: '19:00', endTime: '21:00', venue: { address: 'X, Baner, Pune', city: 'Pune' } },
      blockingEvent: { id: 'event-A-id', organiserId: 'org-A-id', title: 'A Title Secret', date: D, startTime: '18:00', endTime: '20:00', venue: { address: 'Y, Kothrud, Pune', city: 'Pune' } },
      artist: { stageName: 'Asha', user: { displayName: null, name: null } },
    }
    const forB = S.overlapViewFor([row], 'new', now)
    const forA = S.overlapViewFor([row], 'booked', now)
    const b = JSON.stringify(forB)
    const a = JSON.stringify(forA)
    for (const secret of ['A Title Secret', 'event-A-id', 'perf-A', 'org-A-id', 'org-B-id']) assert.ok(!b.includes(secret), `B body leaks ${secret}`)
    for (const secret of ['B Title Secret', 'event-B-id', 'org-B-id', 'org-A-id']) assert.ok(!a.includes(secret), `A body leaks ${secret}`)
    assert.equal(forB[0].requestId, null)
    assert.equal(forA[0].requestId, 'req-1')
    assert.deepEqual(forB[0].timeline.shows.map((x: any) => [x.n, x.area, x.title, x.mine]), [[1, 'Kothrud', null, false], [2, 'Baner', 'B Title Secret', true]])
    assert.deepEqual(forA[0].timeline.shows.map((x: any) => [x.n, x.area, x.title, x.mine]), [[1, 'Kothrud', 'A Title Secret', true], [2, 'Baner', null, false]])
    assert.equal(forA[0].timeline.leaveAt, ist('19:45').toISOString())
    assert.equal(forB[0].timeline.arriveAt, ist('20:15').toISOString())
    // expired reads as EXPIRED; a yes whose times no longer fit reads MOVED; withdrawn is left out
    assert.equal(S.overlapViewFor([row], 'new', ist('18:30'))[0].status, 'EXPIRED')
    const moved = { ...row, status: 'APPROVED', blockingEvent: { ...row.blockingEvent, startTime: '17:00', endTime: '19:30' } }
    assert.equal(S.overlapViewFor([moved], 'new', now)[0].status, 'MOVED')
    assert.equal(S.overlapViewFor([{ ...row, status: 'WITHDRAWN' }], 'new', now).length, 0)
    assert.equal(forB[0].sameOrganiser, false)
    // same organiser for both shows: flagged, and both shows are "your show"
    const same = { ...row, blockingEvent: { ...row.blockingEvent, organiserId: 'org-B-id' } }
    const sv = S.overlapViewFor([same], 'new', now)[0]
    assert.equal(sv.sameOrganiser, true)
    assert.deepEqual(sv.timeline.shows.map((x: any) => x.mine), [true, true])
    const route = read('src/app/api/events/[id]/overlaps/route.ts')
    assert.match(route, /asNew: \[\.\.\.overlapViewFor\(.*'new', now\)/) // B2 item 1: NEEDS_TIMES rows are added after
    assert.match(route, /asBooked: overlapViewFor\(.*'booked', now\)/)
    assert.match(route, /event\.organiser\.userId !== user\.id\) return NextResponse\.json\(\{ error: 'Forbidden' \}, \{ status: 403 \}\)/)
  })

  await test('Needs your action: an open request is an action item for the booked show\'s organiser, with the deadline, gone once expired', async () => {
    const N = await import('../src/lib/needs-action')
    const src = { kind: 'ORG_ANSWER_OVERLAP' as const, id: 'req-1', eventId: 'a', eventTitle: 'Show a', eventDate: new Date('2027-01-30T00:00:00Z'), eventStartTime: '18:00', eventStatus: 'APPROVED', deadline: ist('18:00') }
    const r = N.buildNeedsAction([src], now)
    assert.equal(r.action.length, 1)
    assert.equal(r.action[0].href, '/dashboard/organiser/events/a#overlap-requests')
    assert.equal(N.buildNeedsAction([src], ist('18:01')).action.length, 0)
    const api = read('src/app/api/needs-action/route.ts')
    assert.match(api, /where: \{ status: 'PENDING', expiresAt: \{ gt: now \}, blockingEvent: \{ organiserId \} \}/)
    const en = read('src/lib/i18n/dictionaries/en.ts')
    assert.match(en, /ORG_ANSWER_OVERLAP: \{ text: "Artist asks to play another show at the same time", button: "Answer" \}/)
  })

  // ---- wiring ----
  const handlerBody = (src: string, fn: string) => src.slice(src.indexOf(`export async function ${fn}`))
  const firstWrite = (src: string) => {
    const m = /(prisma|tx)\.(application|performance|artistOverlapRequest)\.(create|update|updateMany|upsert)\(/.exec(src)
    return m ? m.index : Infinity
  }

  await test('approve (PATCH applications/[id]): gate before the status update, re-check in the transaction, 409 ARTIST_OVERLAP', () => {
    const src = handlerBody(read('src/app/api/applications/[id]/route.ts'), 'PATCH')
    const gate = src.indexOf('checkArtistOverlap(')
    assert.ok(gate > 0 && gate < firstWrite(src), 'gate before first write')
    const tx = src.indexOf('prisma.$transaction(async (tx)')
    assert.ok(src.indexOf('assertNoArtistOverlap(tx', tx) > tx)
    assert.ok(src.indexOf('assertNoArtistOverlap(tx', tx) < src.indexOf('tx.application.update', tx), 'status written after the re-check')
    assert.match(src, /overlapConflictBody\(APPROVE_OVERLAP_MESSAGE\), \{ status: 409 \}/)
  })

  await test('apply (POST applications): plan before any write, stays PENDING with an ask, Auto slot re-checked in a transaction', () => {
    const src = handlerBody(read('src/app/api/applications/route.ts'), 'POST')
    const plan = src.indexOf('planOverlapAsk(')
    assert.ok(plan > 0 && plan < firstWrite(src))
    assert.match(src, /shouldAutoApprove = event\.applicationApprovalMode === 'AUTO' && !isWaitlisted && overlapAsks\.length === 0/)
    const auto = src.indexOf('} else if (shouldAutoApprove)')
    assert.ok(src.indexOf('assertNoArtistOverlap(tx', auto) > auto)
    assert.ok(src.indexOf('assertNoArtistOverlap(tx', auto) < src.indexOf('tx.performance.create', auto))
  })

  for (const f of ['src/app/api/events/[id]/invite-artist/route.ts', 'src/app/api/events/[id]/tour-lineup/route.ts']) {
    await test(`${f.split('/')[5]}: 409 with the ask-them-to-apply text, gate before writing and inside the transaction`, () => {
      const src = handlerBody(read(f), 'POST')
      const gate = src.indexOf('checkArtistOverlap(')
      assert.ok(gate > 0 && gate < firstWrite(src))
      const tx = src.indexOf('prisma.$transaction(async (tx)')
      assert.ok(tx > 0 && src.indexOf('assertNoArtistOverlap(tx', tx) > tx)
      assert.ok(src.indexOf('assertNoArtistOverlap(tx', tx) < src.indexOf('tx.application.create', tx))
      assert.match(src, /overlapConflictBody\(INVITE_OVERLAP_MESSAGE\), \{ status: 409 \}/)
    })
  }
  const L = await import('../src/lib/artist-overlap')
  assert.equal(L.INVITE_OVERLAP_MESSAGE, 'This artist has another show at that time. Ask them to apply, so they can say when they are free.')

  await test('waitlist promotion: each candidate gated in its transaction, an overlap skips to the next, never thrown', () => {
    const src = read('src/lib/performance-direct-pay.server.ts')
    const fn = src.slice(src.indexOf('export async function promoteNextWaitlisted'), src.indexOf('export async function expireDirectPayPerformances'))
    assert.match(fn, /for \(const candidate of queue\)/)
    const tx = fn.indexOf('prisma.$transaction(async (tx)')
    assert.ok(fn.indexOf('assertNoArtistOverlap(tx, candidate.artistId', tx) > tx)
    assert.ok(fn.indexOf('assertNoArtistOverlap(tx', tx) < fn.indexOf('tx.application.update', tx))
    assert.match(fn, /if \(isArtistOverlapError\(err\)\) return null/)
  })

  await test('only these five places create a Performance', () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(n) && /\.performance\.(create|createMany|upsert)\(/.test(readFileSync(p, 'utf8'))) files.push(p.replace(/\\/g, '/'))
      }
    }
    walk('src')
    assert.deepEqual(files.sort(), [
      'src/app/api/applications/[id]/route.ts',
      'src/app/api/applications/route.ts',
      'src/app/api/events/[id]/invite-artist/route.ts',
      'src/app/api/events/[id]/tour-lineup/route.ts',
      'src/lib/performance-direct-pay.server.ts',
    ])
  })

  await test('payment: every performance payment route needs an existing Performance row (no row, no payment)', () => {
    const files: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (n === 'route.ts') files.push(p.replace(/\\/g, '/'))
      }
    }
    walk('src/app/api')
    const pay = files.filter((f) => /performance/i.test(f) && /(pay|razorpay|upi|order|checkout|buy-?in)/i.test(f))
    assert.ok(pay.length > 0, 'found performance payment routes')
    for (const f of pay) {
      const src = readFileSync(f, 'utf8')
      assert.ok(/performance\.(findUnique|findFirst|findMany|updateMany|update)\(/.test(src) || /loadPerformance|findPerformance|getPerformance/.test(src), `${f} reads a Performance row`)
      assert.ok(!/performance\.create\(/.test(src), `${f} never creates one`)
    }
  })

  console.log(`artist-overlap-gate: all ${passed} passed`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
