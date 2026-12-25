// B5 (23 Dec 2026) - self-tests for src/lib/needs-action.ts ("Needs your
// action"). Plain Node + assert, run with tsx:
//
//   npx tsx scripts/needs-action.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildNeedsAction, needsActionHref, isOpenSource, fillNeedsActionText, isActionableGuestRequest, guestRequestWhere, type NeedsActionSource, type NeedsActionKind } from '../src/lib/needs-action'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

// 23 Dec 2026, 12:00 India time.
const NOW = new Date('2026-12-23T06:30:00.000Z')
const FUTURE_DAY = '2026-12-30T01:45:00.000Z'
const PAST_DAY = '2026-12-20T01:45:00.000Z'
const inHours = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString()

const src = (kind: NeedsActionKind, extra: Partial<NeedsActionSource> = {}): NeedsActionSource => ({
  kind, id: `${kind}-1`, eventId: 'ev1', eventTitle: 'Open Mic', eventDate: FUTURE_DAY, eventStartTime: '19:00', eventStatus: 'APPROVED', ...extra,
})

const ALL: NeedsActionKind[] = [
  'ORG_REVIEW_APPLICATIONS', 'ORG_PAY_VENUE', 'ORG_VENUE_LOST', 'ORG_REFUND_BALANCE', 'ORG_WAITING_VENUE',
  'ARTIST_PAY_BUYIN', 'ARTIST_PAY_AT_VENUE', 'ARTIST_APPLICATION_REVIEW',
  'VENUE_ACCEPT_REQUEST', 'VENUE_CONFIRM_PAYMENT', 'VENUE_REFUND_BALANCE',
  'AUDIENCE_FINISH_PAYMENT', 'AUDIENCE_GUEST_REQUEST', 'ADMIN_APPROVALS', 'ADMIN_GENRE_REQUESTS', 'ADMIN_EVENT_NOTES',
]
const OWED: NeedsActionKind[] = ['ORG_REFUND_BALANCE', 'VENUE_REFUND_BALANCE']
const WAITING: NeedsActionKind[] = ['ORG_WAITING_VENUE', 'ARTIST_APPLICATION_REVIEW', 'ARTIST_PAY_AT_VENUE']

for (const kind of ALL.filter((k) => !OWED.includes(k))) {
  test(`${kind}: open upcoming item is listed in the right list with one href`, () => {
    const r = buildNeedsAction([src(kind, { amount: 100 })], NOW)
    const list = WAITING.includes(kind) ? r.waiting : r.action
    assert.equal(list.length, 1)
    assert.equal(list[0].kind, kind)
    assert.ok(list[0].href.startsWith('/'))
    assert.equal(r.count, WAITING.includes(kind) ? 0 : 1)
  })
  test(`${kind}: never listed for a cancelled event`, () => {
    assert.equal(isOpenSource(src(kind, { eventStatus: 'CANCELLED' }), NOW), false)
  })
  test(`${kind}: never listed for a past event`, () => {
    assert.equal(isOpenSource(src(kind, { eventDate: PAST_DAY }), NOW), false)
  })
}

for (const kind of OWED) {
  test(`${kind}: listed while money is owed, even for a cancelled or past event`, () => {
    assert.equal(buildNeedsAction([src(kind, { amount: 250 })], NOW).count, 1)
    assert.equal(buildNeedsAction([src(kind, { amount: 250, eventStatus: 'CANCELLED' })], NOW).count, 1)
    assert.equal(buildNeedsAction([src(kind, { amount: 250, eventDate: PAST_DAY })], NOW).count, 1)
  })
  test(`${kind}: gone once nothing is owed`, () => {
    assert.equal(buildNeedsAction([src(kind, { amount: 0 })], NOW).count, 0)
  })
}

test('a passed deadline drops the item (gone once expired)', () => {
  const r = buildNeedsAction([src('ORG_PAY_VENUE', { deadline: inHours(-1) })], NOW)
  assert.equal(r.count, 0)
})

test('a grouped item with count 0 is not listed', () => {
  assert.equal(buildNeedsAction([src('ADMIN_APPROVALS', { eventId: null, eventDate: null, count: 0 })], NOW).count, 0)
  assert.equal(buildNeedsAction([src('ADMIN_APPROVALS', { eventId: null, eventDate: null, count: 3 })], NOW).action[0].count, 3)
})

test('nearest deadline first; items without a deadline sort by event, then last', () => {
  const r = buildNeedsAction([
    src('VENUE_ACCEPT_REQUEST', { id: 'a', deadline: null, eventDate: FUTURE_DAY }),
    src('ORG_PAY_VENUE', { id: 'b', deadline: inHours(30) }),
    src('AUDIENCE_FINISH_PAYMENT', { id: 'c', deadline: inHours(1) }),
    src('ADMIN_APPROVALS', { id: 'd', eventId: null, eventDate: null, count: 2 }),
  ], NOW)
  assert.deepEqual(r.action.map((i) => i.key.split(':')[1]), ['c', 'b', 'a', 'd'])
})

test('a user with several roles sees all their items', () => {
  const r = buildNeedsAction([src('ORG_PAY_VENUE'), src('ARTIST_PAY_BUYIN'), src('VENUE_CONFIRM_PAYMENT'), src('AUDIENCE_GUEST_REQUEST'), src('ARTIST_APPLICATION_REVIEW')], NOW)
  assert.equal(r.count, 4)
  assert.equal(r.waiting.length, 1)
})

test('the same row twice is listed once', () => {
  assert.equal(buildNeedsAction([src('ORG_PAY_VENUE'), src('ORG_PAY_VENUE')], NOW).count, 1)
})

test('hrefs open the matching page', () => {
  assert.equal(needsActionHref({ kind: 'ORG_PAY_VENUE', id: 'vb1', eventId: 'ev1' }), '/dashboard/venue-requests/#booking-vb1')
  assert.equal(needsActionHref({ kind: 'ORG_VENUE_LOST', id: 'vb1', eventId: 'ev1' }), '/dashboard/organiser/events/ev1/edit')
  assert.equal(needsActionHref({ kind: 'ORG_REVIEW_APPLICATIONS', id: 'x', eventId: 'ev1' }), '/dashboard/organiser/events/ev1#applications')
  assert.equal(needsActionHref({ kind: 'ARTIST_PAY_BUYIN', id: 'p1' }), '/dashboard/artist#artist-payments')
  assert.equal(needsActionHref({ kind: 'VENUE_CONFIRM_PAYMENT', id: 'vb1' }), '/dashboard/venue/bookings')
  assert.equal(needsActionHref({ kind: 'AUDIENCE_GUEST_REQUEST', id: 't1' }), '/tickets')
  assert.equal(needsActionHref({ kind: 'ADMIN_APPROVALS', id: 'a' }), '/dashboard/admin/feedback#approvals')
})

test('deadline is returned as ISO; amount and event carried through', () => {
  const r = buildNeedsAction([src('ARTIST_PAY_BUYIN', { deadline: new Date(inHours(5)), amount: 500 })], NOW)
  assert.equal(r.action[0].deadline, inHours(5))
  assert.equal(r.action[0].amount, 500)
  assert.equal(r.action[0].eventTitle, 'Open Mic')
})

test('fillNeedsActionText fills every placeholder', () => {
  assert.equal(fillNeedsActionText('Pay {amount} for {event} by {deadline} ({count})', { amount: '₹500', event: 'Open Mic', deadline: '24 Dec', count: 2 }), 'Pay ₹500 for Open Mic by 24 Dec (2)')
})

const file = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('pushes for these items open the matching page', () => {
  assert.match(file('src/app/api/applications/route.ts'), /url: needsActionHref\(\{ kind: 'ORG_REVIEW_APPLICATIONS', id: eventId, eventId \}\)/)
  assert.match(file('src/app/api/venue-bookings/[id]/route.ts'), /url: needsActionHref\(\{ kind: 'ORG_PAY_VENUE', id: booking\.id \}\)/)
  // The approval push for a buy-in (lineupPush, 23 Dec B2-C1) goes to the same payment card.
  assert.match(file('src/lib/approval-push.ts'), /url: ARTIST_PAYMENTS_URL/)
})

test('the panel shows on every Overview and the Overview menu items carry its badge', () => {
  const shell = file('src/components/DashboardShell.tsx')
  assert.match(shell, /OVERVIEW_PATHS = new Set\(\['\/dashboard\/organiser', '\/dashboard\/artist', '\/dashboard\/venue', '\/dashboard\/audience', '\/dashboard\/admin'\]\)/)
  assert.match(shell, /badgeKey: 'needsAction'/)
})

// B5 FIX-1 - a guest request on a booking that is not CONFIRMED (or whose
// buyer has checked in) can never be accepted, so it must not be listed.
test('guest request: only on a CONFIRMED booking the buyer has not checked in', () => {
  const ok = { status: 'PENDING', bookingStatus: 'CONFIRMED', bookingCheckedInAt: null }
  assert.equal(isActionableGuestRequest(ok), true)
  for (const bookingStatus of ['PENDING', 'CANCELLED', 'REFUNDED', 'EXPIRED']) {
    assert.equal(isActionableGuestRequest({ ...ok, bookingStatus }), false, bookingStatus)
  }
  assert.equal(isActionableGuestRequest({ ...ok, bookingCheckedInAt: NOW }), false)
  assert.equal(isActionableGuestRequest({ ...ok, status: 'ACCEPTED' }), false)
  assert.equal(isActionableGuestRequest({ ...ok, status: 'DECLINED' }), false)
})

test('guest request query matches the rule (same as pending-count)', () => {
  assert.deepEqual(guestRequestWhere('u1'), { taggedUserId: 'u1', status: 'PENDING', booking: { status: 'CONFIRMED', checkedInAt: null } })
  const route = file('src/app/api/needs-action/route.ts')
  assert.match(route, /companionTag\.findMany\(\{\s*where: guestRequestWhere\(userId\)/)
  assert.match(route, /\.filter\(\(g\) => isActionableGuestRequest\(/)
})

console.log(`\n${passed} passed`)
