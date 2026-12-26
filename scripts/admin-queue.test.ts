// 25 Dec 2026 (admin "Review" does nothing, item 1) - self-tests for
// src/lib/admin-queue.ts. Regression shape: on origin/qa the module does not
// exist, /api/needs-action counted Event.status = PENDING_APPROVAL (events
// waiting for a VENUE OWNER) and Review linked to /dashboard/admin itself.
//   npx tsx scripts/admin-queue.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ADMIN_QUEUE_WHERE, ADMIN_QUEUE_SECTIONS, CANCELLED_NOTE_ERROR, adminQueueHref, adminQueueLines, countAdminQueue, sectionFromHash, type AdminQueueDb,
} from '../src/lib/admin-queue'
import { adminNeedsActionSources, buildNeedsAction } from '../src/lib/needs-action'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const file = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

// A tiny in-memory "database" with a where-matcher, used for BOTH the list
// (filter) and the count, so the test proves count === list length.
type Row = Record<string, unknown>
// Supports Prisma's `{ not: X }` too (batch 4 A2: cancelled shows).
const matchOne = (val: unknown, cond: unknown) =>
  cond !== null && typeof cond === 'object' && 'not' in (cond as Record<string, unknown>)
    ? val !== (cond as { not: unknown }).not
    : val === cond
const matches = (row: Row, where: Record<string, unknown>) => Object.entries(where).every(([k, v]) => matchOne(row[k], v))
const DATA: Record<'organiser' | 'venueOwner' | 'genreRequest' | 'event', Row[]> = {
  organiser: [{ id: 'o1', isApproved: false }, { id: 'o2', isApproved: true }],
  venueOwner: [{ id: 'v1', isApproved: true }],
  genreRequest: [{ id: 'g1', status: 'PENDING' }, { id: 'g2', status: 'APPROVED' }],
  event: [
    // Waits for a VENUE OWNER (the QA case): nothing for the admin.
    { id: 'e1', status: 'PENDING_APPROVAL', specialNotesStatus: null },
    { id: 'e2', status: 'PENDING_APPROVAL', specialNotesStatus: 'APPROVED' },
    // A note to review: counted.
    { id: 'e3', status: 'APPROVED', specialNotesStatus: 'PENDING' },
    { id: 'e4', status: 'PENDING_APPROVAL', specialNotesStatus: 'PENDING' },
    // Batch 4 A2 item 2: a cancelled show's note waits for nobody.
    { id: 'e5', status: 'CANCELLED', specialNotesStatus: 'PENDING' },
  ],
}
const model = (rows: Row[]) => ({
  count: async ({ where }: { where: Record<string, unknown> }) => rows.filter((r) => matches(r, where)).length,
  list: (where: Record<string, unknown>) => rows.filter((r) => matches(r, where)),
})
const db = { organiser: model(DATA.organiser), venueOwner: model(DATA.venueOwner), genreRequest: model(DATA.genreRequest), event: model(DATA.event) }

async function main() {
  await test('count equals the lists on the page (same where for both)', async () => {
    const c = await countAdminQueue(db as unknown as AdminQueueDb)
    assert.equal(c.organisers, db.organiser.list(ADMIN_QUEUE_WHERE.organisers).length)
    assert.equal(c.venueOwners, db.venueOwner.list(ADMIN_QUEUE_WHERE.venueOwners).length)
    assert.equal(c.genreRequests, db.genreRequest.list(ADMIN_QUEUE_WHERE.genreRequests).length)
    assert.equal(c.eventNotes, db.event.list(ADMIN_QUEUE_WHERE.eventNotes).length)
    assert.deepEqual(c, { organisers: 1, venueOwners: 0, genreRequests: 1, eventNotes: 2 })
  })

  await test('an event waiting for a venue owner is not counted', async () => {
    const only = { ...db, event: model([{ id: 'e1', status: 'PENDING_APPROVAL', specialNotesStatus: null }]), organiser: model([]), genreRequest: model([]) }
    const c = await countAdminQueue(only as unknown as AdminQueueDb)
    assert.deepEqual(c, { organisers: 0, venueOwners: 0, genreRequests: 0, eventNotes: 0 })
    assert.equal(buildNeedsAction(adminNeedsActionSources(c)).count, 0, 'no "approvals waiting" line')
    assert.ok(!JSON.stringify(ADMIN_QUEUE_WHERE).includes('PENDING_APPROVAL'))
  })

  await test("a cancelled show's pending note is not in the list, the count or Needs your action", async () => {
    const only = { ...db, organiser: model([]), genreRequest: model([]), event: model([{ id: 'c1', status: 'CANCELLED', specialNotesStatus: 'PENDING' }]) }
    const c = await countAdminQueue(only as unknown as AdminQueueDb)
    assert.equal(c.eventNotes, 0)
    assert.equal(only.event.list(ADMIN_QUEUE_WHERE.eventNotes).length, 0, 'the list (same where) is empty too')
    assert.equal(buildNeedsAction(adminNeedsActionSources(c)).count, 0)
    assert.deepEqual(ADMIN_QUEUE_WHERE.eventNotes.status, { not: 'CANCELLED' })
  })

  await test("reviewing a cancelled show's note answers 409 with a clear message; the page drops the card", () => {
    const route = file('src/app/api/admin/event-notes/route.ts')
    assert.match(route, /event\?\.status === 'CANCELLED'[\s\S]{0,200}CANCELLED_NOTE_ERROR[\s\S]{0,40}status: 409/)
    assert.match(CANCELLED_NOTE_ERROR, /cancelled/)
    assert.match(file('src/app/dashboard/admin/feedback/page.tsx'), /res\.status === 409\) setEventNotes/)
  })

  await test('one line per kind that has any, each with its own Review link to its section', () => {
    const r = buildNeedsAction(adminNeedsActionSources({ organisers: 1, venueOwners: 2, genreRequests: 0, eventNotes: 4 }))
    const rows = r.action.map((i) => [i.kind, i.count, i.href])
    assert.deepEqual(rows.sort(), [
      ['ADMIN_APPROVALS', 3, '/dashboard/admin/feedback#approvals'],
      ['ADMIN_EVENT_NOTES', 4, '/dashboard/admin/feedback#event-notes'],
    ])
    assert.deepEqual(adminQueueLines({ organisers: 0, venueOwners: 0, genreRequests: 2, eventNotes: 0 }), [{ section: 'genre-requests', count: 2 }])
    for (const s of ADMIN_QUEUE_SECTIONS) assert.notEqual(adminQueueHref(s).split('#')[0], '/dashboard/admin', 'never the page the panel is on')
  })

  await test('sectionFromHash accepts only the three section ids', () => {
    assert.equal(sectionFromHash('#approvals'), 'approvals')
    assert.equal(sectionFromHash('event-notes'), 'event-notes')
    assert.equal(sectionFromHash('#genre-requests'), 'genre-requests')
    assert.equal(sectionFromHash('#feedback'), null)
    assert.equal(sectionFromHash(''), null)
    assert.equal(sectionFromHash(null), null)
  })

  await test('every count and list goes through the shared module', () => {
    assert.match(file('src/app/api/needs-action/route.ts'), /adminNeedsActionSources\(await countAdminQueue\(prisma\)\)/)
    assert.doesNotMatch(file('src/app/api/needs-action/route.ts'), /status: 'PENDING_APPROVAL'/)
    const cc = file('src/app/api/admin/command-center/route.ts')
    assert.match(cc, /countAdminQueue\(prisma\)/)
    assert.match(cc, /href: adminQueueHref\(l\.section\)/)
    assert.doesNotMatch(cc, /isApproved: false|specialNotesStatus: 'PENDING'/)
    const approvals = file('src/app/api/admin/approvals/route.ts')
    assert.match(approvals, /where: ADMIN_QUEUE_WHERE\.organisers/)
    assert.match(approvals, /where: ADMIN_QUEUE_WHERE\.venueOwners/)
    assert.match(file('src/app/api/admin/genre-requests/route.ts'), /where: ADMIN_QUEUE_WHERE\.genreRequests/)
    assert.match(file('src/app/api/admin/event-notes/route.ts'), /where: ADMIN_QUEUE_WHERE\.eventNotes/)
  })

  await test('the Feedback page has the three section ids and opens the one in the hash', () => {
    const page = file('src/app/dashboard/admin/feedback/page.tsx')
    for (const s of ADMIN_QUEUE_SECTIONS) assert.match(page, new RegExp(`id="${s}"`))
    assert.match(page, /sectionFromHash\(/)
    assert.match(page, /addEventListener\('hashchange'/)
  })

  await test('the two new needs-action lines are in all 12 dictionaries', () => {
    for (const lang of ['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'de', 'fr', 'es']) {
      const d = file(`src/lib/i18n/dictionaries/${lang}.ts`)
      assert.match(d, /ADMIN_GENRE_REQUESTS: \{ text: "[^"]*\{count\}[^"]*", button: "[^"]+" \}/, lang)
      assert.match(d, /ADMIN_EVENT_NOTES: \{ text: "[^"]*\{count\}[^"]*", button: "[^"]+" \}/, lang)
    }
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
