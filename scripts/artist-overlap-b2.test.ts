// Batch 4 part B2 (25 Dec 2026) - the cases part B did not cover.
// (1) Applied to two shows first, booked later: NEEDS_TIMES / MOVED for the
//     artist's card and B's list, the push once per booking.
// (2) Waitlisted, (4) rejected closes requests, (5) same organiser expired,
// (6) "Answer by 8:15 pm today / tomorrow / 31 Jan" and "in time".
// Fails on origin/qa: src/lib/artist-overlap.ts does not exist there.
//   npx tsx scripts/artist-overlap-b2.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

let passed = 0
async function test(name: string, fn: () => Promise<void> | void) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const D = new Date('2027-01-30T00:00:00.000Z')
const ist = (hhmm: string, day = 0) => {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(Date.UTC(2027, 0, 30 + day, h, m) - 330 * 60_000)
}

type Ev = { id: string; title: string; date: Date; startTime: string; endTime: string; status: string; organiserId: string; organiser: { userId: string }; venue: any }
type Perf = { id: string; eventId: string; artistId: string; cancelledAt: Date | null }
type App = { id: string; eventId: string; artistId: string; status: string }
type Req = { id: string; artistId: string; newEventId: string; blockingEventId: string; blockingPerformanceId: string; status: string; leaveAt: Date; arriveAt: Date; expiresAt: Date; createdAt: Date; noAnswerPushAt?: Date | null }

const ev = (id: string, startTime: string, endTime: string, organiserId = `org-${id}`): Ev => ({
  id, title: `Show ${id}`, date: D, startTime, endTime, status: 'APPROVED', organiserId, organiser: { userId: `u-${organiserId}` }, venue: { address: `1 Road, Area ${id}, Pune`, city: 'Pune', state: 'MH' },
})

function fakeDb(events: Ev[], perfs: Perf[], apps: App[], reqs: Req[] = []) {
  const state = { events, perfs, apps, reqs }
  const withEvent = (p: Perf) => ({ ...p, event: state.events.find((e) => e.id === p.eventId)! })
  const evOk = (e: Ev, w: any) => !w || !w.status?.notIn || !w.status.notIn.includes(e.status)
  const db = {
    event: { findUnique: async ({ where }: any) => state.events.find((e) => e.id === where.id) ?? null },
    performance: {
      findMany: async ({ where }: any) =>
        state.perfs
          .filter((p) => p.artistId === where.artistId && p.cancelledAt === null && p.eventId !== where.eventId.not)
          .map(withEvent)
          .filter((p) => evOk(p.event, where.event)),
    },
    application: {
      findMany: async ({ where }: any) =>
        state.apps
          .filter((a) => (!where.artistId || a.artistId === where.artistId) && (!where.eventId || (typeof where.eventId === 'string' ? a.eventId === where.eventId : a.eventId !== where.eventId.not)))
          .filter((a) => where.status.in.includes(a.status))
          .map((a) => ({ ...a, event: state.events.find((e) => e.id === a.eventId)!, artist: { user: { displayName: `Artist ${a.artistId}`, name: null } } }))
          .filter((a) => evOk(a.event, where.event)),
    },
    artistOverlapRequest: {
      findMany: async ({ where }: any) => state.reqs.filter((r) => r.artistId === where.artistId && r.newEventId === where.newEventId),
      updateMany: async ({ where, data }: any) => {
        let count = 0
        for (const r of state.reqs) {
          if (where.id && r.id !== where.id) continue
          if (where.artistId && r.artistId !== where.artistId) continue
          if (where.newEventId && r.newEventId !== where.newEventId) continue
          if (where.status && r.status !== where.status) continue
          if (where.blockingEvent?.organiserId && state.events.find((e) => e.id === r.blockingEventId)?.organiserId !== where.blockingEvent.organiserId) continue
          if (where.expiresAt?.gt && !(r.expiresAt.getTime() > where.expiresAt.gt.getTime())) continue
          if (where.noAnswerPushAt === null && r.noAnswerPushAt) continue
          Object.assign(r, data)
          count++
        }
        return { count }
      },
      create: async ({ data }: any) => {
        const row = { id: `req${state.reqs.length + 1}`, createdAt: new Date(ist('10:00').getTime() + 1000 * (state.reqs.length + 1)), ...data }
        state.reqs.push(row)
        return row
      },
    },
  }
  return { state, db }
}

async function main() {
  const P = await import('../src/lib/artist-overlap')
  const S = await import('../src/lib/artist-overlap.server')
  const now = ist('10:00')

  // ---- Item 1: applied to two shows first, booked later ----
  await test('first case end to end: apply to A and B, A approves, then card data, B row data, times, A yes, B approves', async () => {
    const A = ev('a', '18:00', '20:00')
    const B = ev('b', '19:00', '21:00')
    const { db, state } = fakeDb([A, B], [], [
      { id: 'appA', eventId: 'a', artistId: 'art', status: 'PENDING' },
      { id: 'appB', eventId: 'b', artistId: 'art', status: 'PENDING' },
    ])
    // Both PENDING, nothing blocks yet.
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), {})
    assert.deepEqual(await S.eventOverlapNeedsTimes(db, 'b', now), [])
    // A approves: a Performance on A, application A APPROVED.
    state.perfs.push({ id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null })
    state.apps[0].status = 'APPROVED'
    // B's approve is blocked (409 in the route).
    assert.equal((await S.checkArtistOverlap(db, 'art', 'b', now)).ok, false)
    // The artist's card for B: NEEDS_TIMES, naming A (their own show).
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), { b: [{ status: 'NEEDS_TIMES', show: 'Show a' }] })
    // B's list: the applicant, Approve blocked, only A's time and area.
    const rows = await S.eventOverlapNeedsTimes(db, 'b', now)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].status, 'NEEDS_TIMES')
    assert.equal(rows[0].requestId, null)
    assert.equal(rows[0].timeline, null)
    assert.equal(rows[0].sameOrganiser, false)
    assert.deepEqual(rows[0].otherShow, { start: ist('18:00').toISOString(), end: ist('20:00').toISOString(), area: 'Area a' })
    const body = JSON.stringify(rows)
    assert.ok(!body.includes('Show a') && !body.includes('"a"') && !body.includes('org-a') && !body.includes('pA'), 'no title, id or organiser of A')
    // The artist gives times (the existing POST: planOverlapAsk force + create).
    const plan = (await S.planOverlapAsk(db, 'art', 'b', { pA: { leave: '19:45', arrive: '20:15' } }, now, { force: true })) as any
    assert.equal(plan.asks.length, 1)
    await S.createOverlapRequests(db, 'art', 'b', plan.asks)
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), {}, 'a request now counts')
    assert.deepEqual(await S.eventOverlapNeedsTimes(db, 'b', now), [])
    // A says yes, B may approve.
    state.reqs[0].status = 'APPROVED'
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: true })
  })

  await test('pure helper: none / WITHDRAWN = NEEDS_TIMES, a yes that no longer fits = MOVED, waiting / no / no answer count', () => {
    const A = { id: 'a', date: D, startTime: '18:00', endTime: '20:00', status: 'APPROVED' }
    const B = { id: 'b', date: D, startTime: '19:00', endTime: '21:00', status: 'APPROVED' }
    const pA = { id: 'pA', cancelledAt: null, event: A }
    const r = (status: string, leave = '19:45', arrive = '20:15') => ({ blockingPerformanceId: 'pA', status, expiresAt: ist('18:00'), leaveAt: ist(leave), arriveAt: ist(arrive) })
    assert.deepEqual(P.overlapGaps('PENDING', B, [pA], [], now).map((g) => g.status), ['NEEDS_TIMES'])
    assert.deepEqual(P.overlapGaps('PENDING', B, [pA], [r('WITHDRAWN')], now).map((g) => g.status), ['NEEDS_TIMES'])
    assert.deepEqual(P.overlapGaps('PENDING', B, [pA], [r('APPROVED')], now), [])
    for (const st of ['PENDING', 'DECLINED']) assert.deepEqual(P.overlapGaps('PENDING', B, [pA], [r(st)], now), [])
    assert.deepEqual(P.overlapGaps('PENDING', B, [pA], [r('PENDING')], ist('19:00')), [], 'expired counts (has its own status)')
    // A moved: now 16:00-17:30, the leave time 19:45 no longer fits.
    const Amoved = { ...A, startTime: '16:00', endTime: '18:30' }
    const B2 = { ...B, startTime: '18:00' }
    assert.deepEqual(P.overlapGaps('PENDING', B2, [{ ...pA, event: Amoved }], [r('APPROVED')], now).map((g) => g.status), ['MOVED'])
    assert.equal(P.artistRequestStatus(r('APPROVED'), Amoved, B2, now), 'MOVED')
    assert.equal(P.artistRequestStatus(r('APPROVED'), A, B, now), 'APPROVED')
    // Closed applications have none.
    for (const st of ['APPROVED', 'REJECTED']) assert.deepEqual(P.overlapGaps(st, B, [pA], [], now), [])
  })

  await test('three shows: booked on A and C, applied to B, every blocking show is listed', async () => {
    const { db, state } = fakeDb([ev('a', '17:00', '19:30'), ev('b', '19:00', '21:00'), ev('c', '20:30', '22:30')], [
      { id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null },
      { id: 'pC', eventId: 'c', artistId: 'art', cancelledAt: null },
    ], [{ id: 'appB', eventId: 'b', artistId: 'art', status: 'PENDING' }])
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), { b: [{ status: 'NEEDS_TIMES', show: 'Show a' }, { status: 'NEEDS_TIMES', show: 'Show c' }] })
    assert.equal((await S.eventOverlapNeedsTimes(db, 'b', now)).length, 2)
    // A request for A only: C still needs times.
    state.reqs.push({ id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'PENDING', leaveAt: ist('19:15'), arriveAt: ist('19:30'), expiresAt: ist('17:00'), createdAt: now })
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), { b: [{ status: 'NEEDS_TIMES', show: 'Show c' }] })
  })

  await test('moved: the artist card reads MOVED for a yes whose times no longer fit (route uses artistRequestStatus)', () => {
    const src = read('src/app/api/artist-overlap/route.ts')
    assert.match(src, /artistRequestStatus\(/)
    assert.match(src, /artistOverlapGaps\(/)
  })

  await test('B list: the overlaps route adds the NEEDS_TIMES applicants to asNew', () => {
    const src = read('src/app/api/events/[id]/overlaps/route.ts')
    assert.match(src, /eventOverlapNeedsTimes\(prisma, id, now\)/)
  })

  // ---- The push once per booking ----
  await test('push: booked on A with an open application on B at that time -> one push naming both; none without overlap', async () => {
    const { db } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00'), ev('c', '19:30', '22:00'), ev('d', '21:00', '23:00'), ev('e', '10:00', '12:00')], [], [
      { id: 'appB', eventId: 'b', artistId: 'art', status: 'PENDING' },
      { id: 'appC', eventId: 'c', artistId: 'art', status: 'WAITLISTED' },
      { id: 'appD', eventId: 'd', artistId: 'art', status: 'PENDING' },
    ])
    const push = await S.bookedOverlapPushFor(db, 'art', 'a')
    assert.deepEqual(push, {
      title: 'Say when you are free',
      body: 'You are booked for "Show a". You also applied for "Show b" and "Show c" at the same time: say when you are free.',
      url: '/dashboard/artist/events',
    })
    assert.equal(P.bookedOverlapPush('A', ['B']).body, 'You are booked for "A". You also applied for "B" at the same time: say when you are free.')
    // D (9 to 11 pm) only touches B (ends 9 pm): only C is named.
    assert.equal((await S.bookedOverlapPushFor(db, 'art', 'd'))!.body, 'You are booked for "Show d". You also applied for "Show c" at the same time: say when you are free.')
    assert.equal(await S.bookedOverlapPushFor(db, 'art', 'e'), null, 'no open application at that time: no push')
  })

  await test('push: sent once after the response, a failing lookup or push never throws', async () => {
    const { db } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [], [{ id: 'appB', eventId: 'b', artistId: 'art', status: 'PENDING' }])
    const sent: any[] = []
    const jobs: Array<() => Promise<void>> = []
    S.notifyBookedOverlap(db, async (u, p) => { sent.push([u, p.body]) }, (fn) => { jobs.push(fn) }, 'u-art', 'art', 'a')
    assert.equal(sent.length, 0, 'not before the response')
    for (const j of jobs) await j()
    assert.equal(sent.length, 1)
    assert.equal(sent[0][0], 'u-art')
    const broken = { event: { findUnique: async () => { throw new Error('db down') } }, application: { findMany: async () => [] } }
    const jobs2: Array<() => Promise<void>> = []
    S.notifyBookedOverlap(broken, async () => { throw new Error('push down') }, (fn) => { jobs2.push(fn) }, 'u', 'art', 'a')
    for (const j of jobs2) await j() // must not reject
    S.notifyBookedOverlap(db, async () => { throw new Error('push down') }, () => { throw new Error('after down') }, 'u', 'art', 'a')
  })

  await test('push wiring: approve route, Auto approval, waitlist promotion, invite and tour line-up all send it', () => {
    for (const f of [
      'src/app/api/applications/[id]/route.ts',
      'src/app/api/applications/route.ts',
      'src/lib/performance-direct-pay.server.ts',
      'src/app/api/events/[id]/invite-artist/route.ts',
      'src/app/api/events/[id]/tour-lineup/route.ts',
    ]) {
      assert.match(read(f), /notifyBookedOverlap\(/, f)
    }
  })

  // ---- Item 2: waitlisted ----
  await test('waitlisted: a skipped WAITLISTED artist gets NEEDS_TIMES too, and the POST accepts WAITLISTED', async () => {
    const { db } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null }], [
      { id: 'appB', eventId: 'b', artistId: 'art', status: 'WAITLISTED' },
    ])
    assert.deepEqual(await S.artistOverlapGaps(db, 'art', now), { b: [{ status: 'NEEDS_TIMES', show: 'Show a' }] })
    assert.equal((await S.eventOverlapNeedsTimes(db, 'b', now)).length, 1)
    assert.match(read('src/app/api/artist-overlap/route.ts'), /status: \{ in: \[\.\.\.OPEN_APPLICATION_STATUSES\] \}/)
  })

  // ---- Item 4: rejected ----
  await test('rejected: the open requests of that application close (WITHDRAWN), so no "no answer" push goes out', async () => {
    const { db, state } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null }], [])
    state.reqs.push({ id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'PENDING', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('18:00'), createdAt: now, noAnswerPushAt: null })
    state.reqs.push({ id: 'r2', artistId: 'other', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pX', status: 'PENDING', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('18:00'), createdAt: now, noAnswerPushAt: null })
    await S.closeRequestsForApplication(db, 'art', 'b', now)
    assert.equal(state.reqs[0].status, 'WITHDRAWN')
    assert.equal(state.reqs[1].status, 'PENDING', 'another artist untouched')
    const src = read('src/app/api/applications/[id]/route.ts')
    assert.match(src, /closeRequestsForApplication\(prisma, application\.artistId, application\.eventId, now\)/)
  })

  // ---- Item 5: same organiser, expired ----
  await test('same organiser: their confirm stores the yes also after the request expired; another organiser\'s request is untouched', async () => {
    const A = ev('a', '18:00', '20:00', 'org1')
    const B = ev('b', '19:00', '21:00', 'org1')
    const C = ev('c', '19:30', '21:30', 'org2')
    const { db, state } = fakeDb([A, B, C], [{ id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null }], [])
    state.reqs.push({ id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'PENDING', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('09:00'), createdAt: ist('08:00') })
    assert.equal(await S.approveOwnOverlapRequests(db, 'org1', 'art', 'b', 'u-org1', now), 1)
    assert.equal(state.reqs[0].status, 'APPROVED')
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: true })
    state.reqs.push({ id: 'r2', artistId: 'art', newEventId: 'c', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'PENDING', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('09:00'), createdAt: ist('08:00') })
    assert.equal(await S.approveOwnOverlapRequests(db, 'org2', 'art', 'c', 'u-org2', now), 0)
    assert.equal(state.reqs[1].status, 'PENDING')
  })

  await test('same organiser: never an "other organiser" text on either page', () => {
    assert.equal(P.overlapReasonKey({ status: 'EXPIRED', sameOrganiser: true }), null)
    assert.equal(P.overlapReasonKey({ status: 'PENDING', sameOrganiser: true }), null)
    assert.equal(P.overlapReasonKey({ status: 'DECLINED', sameOrganiser: true }), 'overlapYouDeclined')
    assert.equal(P.overlapReasonKey({ status: 'APPROVED', sameOrganiser: true }), 'overlapYouApproved')
    assert.equal(P.overlapReasonKey({ status: 'EXPIRED', sameOrganiser: false }), 'overlapOtherNoAnswer')
    assert.equal(P.overlapReasonKey({ status: 'PENDING', sameOrganiser: false }), 'overlapWaitingOther')
    assert.equal(P.overlapReasonKey({ status: 'DECLINED', sameOrganiser: false }), 'overlapOtherNo')
    assert.equal(P.overlapReasonKey({ status: 'APPROVED', sameOrganiser: false }), 'overlapOtherYes')
    assert.equal(P.overlapReasonKey({ status: 'NEEDS_TIMES', sameOrganiser: true }), 'overlapNeedsTimesRow')
    assert.equal(P.overlapReasonKey({ status: 'MOVED', sameOrganiser: false }), 'overlapMoved')
    for (const st of ['PENDING', 'DECLINED', 'EXPIRED', 'APPROVED', 'MOVED', 'NEEDS_TIMES']) {
      const k = P.overlapReasonKey({ status: st, sameOrganiser: true })
      assert.ok(!k || !/Other/.test(k), `${st}: ${k}`)
    }
    assert.ok(P.isOverlapBlocking({ status: 'NEEDS_TIMES', sameOrganiser: true }))
    assert.ok(!P.isOverlapBlocking({ status: 'EXPIRED', sameOrganiser: true }))
    assert.ok(P.isOverlapBlocking({ status: 'EXPIRED', sameOrganiser: false }))
    assert.ok(!P.isOverlapBlocking({ status: 'APPROVED', sameOrganiser: false }))
    assert.match(read('src/app/dashboard/organiser/events/[id]/page.tsx'), /overlapReasonKey\(/)
  })

  await test('same organiser: no "no answer" push after the limit, and no "other organiser" push to themselves on an answer', async () => {
    const claimed: string[] = []
    const db = {
      artistOverlapRequest: {
        findMany: async () => [
          { id: 'same', newEvent: { id: 'b', title: 'Show b', organiserId: 'org1', organiser: { userId: 'u1' } }, blockingEvent: { organiserId: 'org1' }, artist: { userId: 'u-art' } },
          { id: 'two', newEvent: { id: 'c', title: 'Show c', organiserId: 'org2', organiser: { userId: 'u2' } }, blockingEvent: { organiserId: 'org1' }, artist: { userId: 'u-art' } },
        ],
        updateMany: async ({ where }: any) => (claimed.push(where.id), { count: 1 }),
      },
    }
    const sent: string[] = []
    assert.equal(await S.overlapNoAnswerPass(db as any, async (u) => { sent.push(u) }, now, 10), 1)
    assert.deepEqual(claimed, ['same', 'two'], 'both claimed, so never sent later')
    assert.deepEqual(sent, ['u-art', 'u2'])
    const one = {
      id: 'r1', status: 'PENDING', expiresAt: ist('18:00'),
      blockingEvent: { organiserId: 'org1', organiser: { userId: 'u1' } },
      newEvent: { id: 'b', title: 'Show b', organiserId: 'org1', organiser: { userId: 'u1' } },
      artist: { userId: 'u-art', user: { displayName: 'Asha', name: null } },
    }
    const ddb = { artistOverlapRequest: { findUnique: async () => one, updateMany: async () => ({ count: 1 }) } }
    const res = (await S.decideOverlapRequest(ddb, 'r1', { id: 'u1', role: 'ORGANISER' }, 'APPROVE', now)) as any
    assert.deepEqual(res.pushes.map((p: any) => p.userId), ['u-art'])
    assert.match(read('src/app/api/artist-overlap/route.ts'), /=== 'APPROVED' && a\.perf\.event\.organiser\.userId !== event\?\.organiser\.userId\) yesVoided = true/)
  })

  // ---- Item 6: answer-by time ----
  await test('answer by: today, tomorrow, else the date (India time); the no-answer push says "in time"', async () => {
    assert.equal(P.answerByText(ist('20:15'), ist('10:00')), '8:15 pm today')
    assert.equal(P.answerByText(ist('20:15', 1), ist('21:00')), '8:15 pm tomorrow')
    assert.equal(P.answerByText(ist('20:15', 2), ist('21:00')), '8:15 pm, 1 Feb')
    // 11:30 pm India on the 30th is 18:00 UTC; 00:30 India on the 31st is still the 30th in UTC.
    assert.equal(P.answerByText(ist('00:30', 1), ist('23:30')), '12:30 am tomorrow')
    const booked = { id: 'a', date: D, startTime: '19:00', endTime: '21:00' }
    const fresh = { id: 'b', date: D, startTime: '18:00', endTime: '20:00' }
    assert.match(P.overlapAskPush('Asha', booked, fresh, ist('19:45'), ist('20:15'), ist('18:00'), ist('10:00')).body, /Answer by 6:00 pm today\.$/)
    const { db, state } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [], [])
    ;(db.artistOverlapRequest as any).findMany = async () => state.reqs.filter((r) => r.status === 'PENDING' && !r.noAnswerPushAt).map((r) => ({ id: r.id, newEvent: { id: 'b', title: 'Show b', organiser: { userId: 'u-b' } }, artist: { userId: 'u-art' } }))
    state.reqs.push({ id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'PENDING', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('09:00'), createdAt: ist('08:00'), noAnswerPushAt: null })
    const sent: string[] = []
    await S.overlapNoAnswerPass(db as any, async (_u, p) => { sent.push(p.body) }, now, 10)
    assert.equal(sent.length, 2)
    assert.ok(sent.every((b) => b.startsWith('No answer in time means no')))
    assert.ok(!sent.some((b) => b.includes('24 hours')))
  })

  // ---- Item 3: changing times ----
  await test('change times: the card offers it while waiting and after a yes; give / ask again come first', () => {
    assert.equal(P.artistOverlapAction(['NEEDS_TIMES']), 'give')
    assert.equal(P.artistOverlapAction(['MOVED', 'PENDING']), 'give')
    assert.equal(P.artistOverlapAction(['DECLINED', 'APPROVED']), 'askAgain')
    assert.equal(P.artistOverlapAction(['EXPIRED']), 'askAgain')
    assert.equal(P.artistOverlapAction(['PENDING']), 'change')
    assert.equal(P.artistOverlapAction(['APPROVED']), 'change')
    assert.equal(P.artistOverlapAction([]), null)
    const page = read('src/app/dashboard/artist/events/page.tsx')
    assert.match(page, /isOpenApplication\(existingStatus\) && \(overlapStatus/)
    assert.match(page, /data-afa-overlap-change-times/)
    assert.match(page, /data-afa-overlap-give-times/)
  })

  await test('change times after a yes: a new PENDING request replaces it, the gate closes until the other organiser answers again', async () => {
    const { db, state } = fakeDb([ev('a', '18:00', '20:00'), ev('b', '19:00', '21:00')], [{ id: 'pA', eventId: 'a', artistId: 'art', cancelledAt: null }], [{ id: 'appB', eventId: 'b', artistId: 'art', status: 'PENDING' }])
    state.reqs.push({ id: 'r1', artistId: 'art', newEventId: 'b', blockingEventId: 'a', blockingPerformanceId: 'pA', status: 'APPROVED', leaveAt: ist('19:45'), arriveAt: ist('20:15'), expiresAt: ist('18:00'), createdAt: ist('08:00') })
    assert.deepEqual(await S.checkArtistOverlap(db, 'art', 'b', now), { ok: true })
    const plan = (await S.planOverlapAsk(db, 'art', 'b', { pA: { leave: '19:30', arrive: '20:00' } }, now, { force: true })) as any
    assert.equal(plan.asks.length, 1)
    await S.createOverlapRequests(db, 'art', 'b', plan.asks)
    assert.equal((await S.checkArtistOverlap(db, 'art', 'b', now)).ok, false)
    // While waiting, the same times may be sent again (a change, not a re-ask after a no).
    const again = (await S.planOverlapAsk(db, 'art', 'b', { pA: { leave: '19:30', arrive: '20:00' } }, now, { force: true })) as any
    assert.equal(again.asks.length, 1)
  })

  console.log(`artist-overlap-b2: all ${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
