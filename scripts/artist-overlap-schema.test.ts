// 26 Dec 2026 - every overlap query must name only fields that exist.
//
// Found on the preview: GET /api/events/[id]/overlaps answered 500 every time
// ("Unknown field `stageName` for select statement on model `Artist`"), so an
// organiser never saw an overlap request. tsc did not catch it (the db is
// typed loosely in artist-overlap.server.ts) and the browser specs mock the
// route. This test runs every query of that file against a fake db that checks
// each where / select / data / orderBy key against prisma/schema.prisma.
//
//   npx tsx scripts/artist-overlap-schema.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8')
const models = new Map<string, Map<string, string>>()
for (const m of schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
  const fields = new Map<string, string>()
  for (const line of m[2].split('\n')) {
    const f = /^\s+(\w+)\s+(\w+)(\[\])?\??/.exec(line)
    if (f) fields.set(f[1], f[2])
  }
  models.set(m[1], fields)
}

function check(model: string, node: unknown, kind: 'where' | 'select' | 'data', path: string) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) return node.forEach((n, i) => check(model, n, kind, `${path}[${i}]`))
  const fields = models.get(model)
  assert.ok(fields, `model ${model} exists`)
  for (const [k, v] of Object.entries(node)) {
    if (kind === 'where' && ['OR', 'AND', 'NOT'].includes(k)) { check(model, v, kind, `${path}.${k}`); continue }
    assert.ok(fields.has(k), `${path}.${k}: "${k}" is not a field of ${model}`)
    const target = fields.get(k)!
    if (!models.has(target) || !v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    if (kind === 'select') {
      if (o.select) check(target, o.select, 'select', `${path}.${k}.select`)
      if (o.where) check(target, o.where, 'where', `${path}.${k}.where`)
    } else if (kind === 'where') check(target, v, 'where', `${path}.${k}`)
  }
}

const seen = new Set<string>()
function fakeDb(rows: Record<string, unknown>) {
  const model = (name: string, prop: string) =>
    new Proxy({}, {
      get: (_t, op: string) => async (args: Record<string, unknown>) => {
        const at = `${prop}.${op}`
        seen.add(at)
        check(name, args.where, 'where', `${at}.where`)
        check(name, args.select, 'select', `${at}.select`)
        check(name, args.data, 'data', `${at}.data`)
        check(name, args.orderBy, 'where', `${at}.orderBy`)
        if (op === 'findMany') return rows[prop] ?? []
        if (op === 'findUnique') return (rows[`${prop}One`] ?? (rows[prop] as unknown[] | undefined)?.[0]) ?? null
        if (op === 'updateMany') return { count: 1 }
        return args.data
      },
    })
  return {
    event: model('Event', 'event'),
    performance: model('Performance', 'performance'),
    application: model('Application', 'application'),
    artistOverlapRequest: model('ArtistOverlapRequest', 'artistOverlapRequest'),
    $executeRaw: async () => 0,
  } as any
}

async function main() {
  const S = await import('../src/lib/artist-overlap.server')
  const now = new Date('2027-01-10T06:00:00Z')
  const show = (id: string, startTime: string, endTime: string) => ({
    id, title: id, date: new Date('2027-01-20T00:00:00Z'), startTime, endTime, status: 'APPROVED', organiserId: `org-${id}`,
    organiser: { userId: `user-${id}` }, venue: { address: 'Lane 5, Kothrud, Pune', city: 'Pune', state: 'Maharashtra' },
  })
  const a = show('A', '18:00', '20:00')
  const b = show('B', '19:00', '21:00')
  const artist = { userId: 'u', user: { displayName: 'Asha', name: 'asha' } }
  const request = {
    id: 'r', artistId: 'art', blockingPerformanceId: 'p', status: 'PENDING', expiresAt: new Date('2027-01-11T06:00:00Z'),
    leaveAt: new Date('2027-01-20T14:15:00Z'), arriveAt: new Date('2027-01-20T14:45:00Z'), createdAt: now, newEvent: b, blockingEvent: a, artist,
  }
  const db = fakeDb({
    eventOne: b,
    performance: [{ id: 'p', cancelledAt: null, eventId: 'A', event: a }],
    application: [{ eventId: 'B', artistId: 'art', status: 'PENDING', artist, event: b }],
    artistOverlapRequest: [],
    artistOverlapRequestOne: request,
  })

  // The select the organiser page's route sends (this one was broken).
  check('ArtistOverlapRequest', S.OVERLAP_VIEW_SELECT, 'select', 'OVERLAP_VIEW_SELECT')
  const view = S.overlapViewFor([request as any], 'booked', now)
  assert.equal(view[0].artistName, 'Asha')

  const needs = await S.eventOverlapNeedsTimes(db, 'B', now)
  assert.equal(needs.length, 1)
  assert.equal(needs[0].artistName, 'Asha')
  assert.equal(needs[0].status, 'NEEDS_TIMES')

  await S.artistOverlapGaps(db, 'art', now)
  await S.bookedOverlapPushFor(db, 'art', 'A')
  await S.checkArtistOverlap(db, 'art', 'B', now)
  await assert.rejects(() => S.assertNoArtistOverlap(db, 'art', 'B', now))
  const plan = await S.planOverlapAsk(db, 'art', 'B', { p: { leave: '19:45', arrive: '20:15' } }, now)
  assert.ok(plan && 'asks' in plan)
  await S.createOverlapRequests(db, 'art', 'B', plan.asks)
  const yes = await S.decideOverlapRequest(db, 'r', { id: 'user-A', role: 'ORGANISER' }, 'APPROVE', now)
  assert.equal(yes.ok, true)
  await S.approveOwnOverlapRequests(db, 'org-A', 'art', 'B', 'user-A', now)
  await S.closeOpenOverlapRequests(db, { eventId: 'A' }, now)
  await S.closeOpenOverlapRequests(db, { blockingPerformanceId: 'p' }, now)
  await S.closeRequestsForApplication(db, 'art', 'B', now)
  const late = fakeDb({ artistOverlapRequest: [request] })
  assert.equal(await S.overlapNoAnswerPass(late, async () => {}, new Date('2027-01-12T06:00:00Z'), 10), 1)

  // The check itself finds the 26 Dec shape.
  assert.throws(() => check('ArtistOverlapRequest', { artist: { select: { stageName: true } } }, 'select', 'x'), /stageName/)
  console.log(`ok - ${seen.size} kinds of overlap query name only fields of the schema`)
}
main().catch((e) => { console.error(e); process.exit(1) })
