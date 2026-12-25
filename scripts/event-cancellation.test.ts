// BUG-2612-054 - self-tests for src/lib/event-cancellation.ts: the Unpublish
// guard (unpublishBlockers) and the Cancel-event plan (planEventCancellation).
//   npx tsx scripts/event-cancellation.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  AUTO_CANCELLED_LINE_EN,
  autoCancelData,
  cancellationMessage,
  eventAutoCancelled,
  rowCancelledAutomatically,
  isActiveBooking,
  isActiveVenueBooking,
  parseCancelReason,
  planEventCancellation,
  planPerformanceCancellations,
  unpublishBlockers,
  type ApplicationRow,
  type BookingRow,
  type VenueBookingRow,
} from '../src/lib/event-cancellation'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const NOW = new Date('2026-12-21T10:00:00.000Z')
const later = new Date(NOW.getTime() + 10 * 60 * 1000)
const earlier = new Date(NOW.getTime() - 10 * 60 * 1000)

const b = (id: string, over: Partial<BookingRow> = {}): BookingRow => ({ id, userId: `u-${id}`, status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', totalAmount: 198, ...over })
const vb = (id: string, over: Partial<VenueBookingRow> = {}): VenueBookingRow => ({ id, status: 'CONFIRMED', directPayStatus: null, amount: 7500, ownerUserId: 'owner', venueName: 'The Hall', ...over })
const app = (id: string, status: string): ApplicationRow => ({ id, status, artistUserId: `a-${id}` })
const empty = { bookings: [] as BookingRow[], venueBookings: [] as VenueBookingRow[], applications: [] as ApplicationRow[] }

// ---- A. Unpublish guard ----------------------------------------------------

test('an event with nothing attached unpublishes as before', () => {
  assert.deepEqual(unpublishBlockers(empty, NOW), { blocked: false, tickets: 0, venueBookings: 0, venueConfirmed: false, artists: 0 })
})

test('BUG-2612-054: 3 tickets, a confirmed venue booking and 1 artist block Unpublish with counts', () => {
  const r = unpublishBlockers({
    bookings: [b('1'), b('2'), b('3', { status: 'PENDING', expiresAt: later }), b('4', { status: 'CANCELLED' })],
    venueBookings: [vb('v1'), vb('v2', { status: 'CANCELLED' })],
    applications: [app('p1', 'APPROVED'), app('p2', 'PENDING'), app('p3', 'REJECTED')],
  }, NOW)
  assert.deepEqual(r, { blocked: true, tickets: 3, venueBookings: 1, venueConfirmed: true, artists: 1 })
})

test('each commitment alone blocks', () => {
  assert.equal(unpublishBlockers({ ...empty, bookings: [b('1')] }, NOW).blocked, true)
  assert.equal(unpublishBlockers({ ...empty, venueBookings: [vb('v', { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' })] }, NOW).blocked, true)
  assert.equal(unpublishBlockers({ ...empty, applications: [app('p', 'APPROVED')] }, NOW).blocked, true)
})

test('expired holds, refunded/cancelled tickets, declined or expired venue bookings and non-approved artists do not block', () => {
  const r = unpublishBlockers({
    bookings: [b('1', { status: 'PENDING', expiresAt: earlier }), b('2', { status: 'REFUNDED' }), b('3', { status: 'CANCELLED' })],
    venueBookings: [vb('v1', { status: 'CANCELLED' }), vb('v2', { status: 'REFUNDED' }), vb('v3', { status: 'PENDING', directPayStatus: 'EXPIRED' }), vb('v4', { status: 'PENDING', directPayStatus: 'CANCELLED' })],
    applications: [app('p1', 'PENDING'), app('p2', 'WAITLISTED'), app('p3', 'REJECTED')],
  }, NOW)
  assert.equal(r.blocked, false)
})

test('isActiveBooking / isActiveVenueBooking edges', () => {
  assert.equal(isActiveBooking(b('x', { status: 'PENDING', expiresAt: null }), NOW), true)
  assert.equal(isActiveBooking(b('x', { status: 'PENDING', expiresAt: NOW }), NOW), false)
  assert.equal(isActiveVenueBooking(vb('x', { status: 'PENDING', directPayStatus: 'PAID_MARKED' })), true)
})

// ---- B. Cancel event plan --------------------------------------------------

test('cancelling an already-cancelled event is a no-op', () => {
  assert.deepEqual(planEventCancellation({ status: 'CANCELLED' }, [b('1')], [vb('v')], [app('p', 'APPROVED')], { now: NOW }), { ok: true, noop: true })
})

test('pay-at-entry + free tickets are cancelled with nothing to refund; one notice per person', () => {
  const plan = planEventCancellation(
    { status: 'APPROVED' },
    [b('1'), b('2', { userId: 'u-1' }), b('3', { paymentMethod: 'NONE', totalAmount: 0 }), b('4', { status: 'CANCELLED' })],
    [], [], { now: NOW },
  )
  assert.ok(plan.ok && !plan.noop)
  if (!plan.ok || plan.noop) return
  assert.deepEqual(plan.bookingIds, ['1', '2', '3'])
  assert.deepEqual(plan.notices, [
    { kind: 'audience', userId: 'u-1', bookingId: '1' },
    { kind: 'audience', userId: 'u-3', bookingId: '3' },
  ])
  assert.equal(plan.counts.tickets, 3)
})

// B9-11 (23 Dec) - the popup said "1 ticket" while the banner said "3 tickets are sold"
// for ONE booking of 3 seats, and counted a withdrawn artist's application.
test('B9-11: counts are bookings + seats, and artists still in the lineup only', () => {
  const plan = planEventCancellation(
    { status: 'APPROVED' },
    [b('1', { seats: { GENERAL: 3 } })],
    [],
    [{ id: 'app-withdrawn', status: 'APPROVED', artistUserId: 'hrithik' }],
    { now: NOW, lineupArtists: 0 },
  )
  assert.ok(plan.ok && !plan.noop)
  if (!plan.ok || plan.noop) return
  assert.equal(plan.counts.tickets, 1)
  assert.equal(plan.counts.seats, 3)
  assert.equal(plan.counts.artists, 0)
  // The withdrawn artist's application is still closed and told, just not counted.
  assert.deepEqual(plan.applicationIds, ['app-withdrawn'])
})

test('an active ONLINE paid booking refuses the cancel unless a refund path is available', () => {
  const rows = [b('1'), b('2', { paymentMethod: 'ONLINE', totalAmount: 500 })]
  assert.deepEqual(planEventCancellation({ status: 'APPROVED' }, rows, [], [], { now: NOW }), { ok: false, code: 'ONLINE_PAID_BOOKINGS', onlinePaid: 1 })
  const ok = planEventCancellation({ status: 'APPROVED' }, rows, [], [], { now: NOW, onlineRefundAvailable: true })
  assert.equal(ok.ok, true)
  // A cancelled online booking does not block.
  assert.equal(planEventCancellation({ status: 'APPROVED' }, [b('3', { paymentMethod: 'ONLINE', totalAmount: 500, status: 'REFUNDED' })], [], [], { now: NOW }).ok, true)
})

test('R2: online bookings paid into the organiser\'s connected account (oauthRefundableIds) do not block; others still do', () => {
  const rows = [b('o1', { paymentMethod: 'ONLINE', totalAmount: 410 }), b('o2', { paymentMethod: 'ONLINE', totalAmount: 210 })]
  const ok = planEventCancellation({ status: 'APPROVED' }, rows, [], [], { now: NOW, oauthRefundableIds: new Set(['o1', 'o2']) })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.ok && !ok.noop ? ok.bookingIds : null, ['o1', 'o2'])
  assert.deepEqual(planEventCancellation({ status: 'APPROVED' }, rows, [], [], { now: NOW, oauthRefundableIds: new Set(['o1']) }), { ok: false, code: 'ONLINE_PAID_BOOKINGS', onlinePaid: 1 })
})

test('organiser cancels = full refund of venue money marked paid; unpaid venue bookings carry no refund', () => {
  const plan = planEventCancellation({ status: 'APPROVED' }, [], [
    vb('paid', { directPayStatus: 'CONFIRMED', confirmedAt: NOW }),
    vb('marked', { status: 'PENDING', directPayStatus: 'PAID_MARKED', paidMarkedAt: NOW, amount: 2000 }),
    vb('awaiting', { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }),
    vb('gone', { status: 'CANCELLED' }),
  ], [], { now: NOW })
  if (!plan.ok || plan.noop) throw new Error('expected a plan')
  assert.deepEqual(plan.venueBookings, [
    { id: 'paid', directRefundStatus: 'DUE', refundDue: 7500 },
    { id: 'marked', directRefundStatus: 'DUE', refundDue: 2000 },
    { id: 'awaiting', directRefundStatus: null, refundDue: 0 },
  ])
  assert.equal(plan.counts.refundDue, 9500)
  assert.deepEqual(plan.notices.map((n) => n.kind), ['venueOwner', 'venueOwner', 'venueOwner'])
  assert.deepEqual(plan.notices[0], { kind: 'venueOwner', userId: 'owner', venueBookingId: 'paid', refundDue: 7500, venueName: 'The Hall' })
})

test('approved, pending and waitlisted artists are freed and told; rejected are left alone', () => {
  const plan = planEventCancellation({ status: 'APPROVED' }, [], [], [app('a', 'APPROVED'), app('p', 'PENDING'), app('w', 'WAITLISTED'), app('r', 'REJECTED')], { now: NOW })
  if (!plan.ok || plan.noop) throw new Error('expected a plan')
  assert.deepEqual(plan.applicationIds, ['a', 'p', 'w'])
  assert.deepEqual(plan.notices, [
    { kind: 'artist', userId: 'a-a', applicationId: 'a' },
    { kind: 'artist', userId: 'a-p', applicationId: 'p' },
    { kind: 'artist', userId: 'a-w', applicationId: 'w' },
  ])
})

test('a draft or pending-approval event can be cancelled too (nothing attached = empty plan)', () => {
  const plan = planEventCancellation({ status: 'DRAFT' }, [], [], [], { now: NOW })
  assert.deepEqual(plan, { ok: true, noop: false, bookingIds: [], venueBookings: [], applicationIds: [], notices: [], counts: { tickets: 0, seats: 0, venueBookings: 0, artists: 0, refundDue: 0 } }) // B9-11 added seats
})

test('the reason is required, 10-300 characters after trimming', () => {
  assert.equal(parseCancelReason(undefined).ok, false)
  assert.equal(parseCancelReason('  123456789 ').ok, false)
  assert.deepEqual(parseCancelReason('  1234567890 '), { ok: true, value: '1234567890' })
  assert.equal(parseCancelReason('x'.repeat(300)).ok, true)
  assert.equal(parseCancelReason('x'.repeat(301)).ok, false)
})

test('notices: ticket holder, venue owner (with refund due) and artist', () => {
  const ev = { id: 'e1', title: 'Open Mic', dateLabel: '24 Dec 2026', reason: 'The venue flooded.' }
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
  const a = cancellationMessage({ kind: 'audience', userId: 'u', bookingId: 'b' }, ev, inr)
  // B9-10 (23 Dec): order changed on purpose - what happens first, the reason last (push cut-off).
  assert.equal(a.body, 'Open Mic on 24 Dec 2026 was cancelled by the organiser. Your seats are released. Reason: The venue flooded.')
  assert.equal(a.url, '/tickets')
  const v = cancellationMessage({ kind: 'venueOwner', userId: 'o', venueBookingId: 'v', refundDue: 7500, venueName: 'Hall' }, ev, inr)
  assert.match(v.body, /full refund of ₹7,500 is due/)
  const v0 = cancellationMessage({ kind: 'venueOwner', userId: 'o', venueBookingId: 'v', refundDue: 0, venueName: 'Hall' }, ev, inr)
  assert.doesNotMatch(v0.body, /refund/)
  const r = cancellationMessage({ kind: 'artist', userId: 'x', applicationId: 'p' }, ev, inr)
  assert.match(r.body, /Your slot is released\. Reason: The venue flooded\.$/)
})

// B9-10 (23 Dec) - the holder's push cut off after "Reason: Bro it..." so the refund was never seen.
test('B9-10: holder push leads with the refund, reason last', () => {
  const ev = { id: 'e1', title: 'Mausami ki Masti', dateLabel: '24 Dec 2026', reason: 'Bro it is raining too hard to hold the show tonight, sorry' }
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
  const a = cancellationMessage({ kind: 'audience', userId: 'u', bookingId: 'b', refund: 610 }, ev, inr)
  assert.ok(a.body.startsWith('₹610 will be refunded in full. '), a.body)
  assert.ok(a.body.endsWith(`Reason: ${ev.reason}`), a.body)
  assert.ok(a.body.indexOf('₹610') < a.body.indexOf('Reason:'))
  const free = cancellationMessage({ kind: 'audience', userId: 'u', bookingId: 'b' }, ev, inr)
  assert.doesNotMatch(free.body, /refunded/)
  const v = cancellationMessage({ kind: 'venueOwner', userId: 'o', venueBookingId: 'v', refundDue: 7000, venueName: 'Hall' }, ev, inr)
  assert.ok(v.body.indexOf('₹7,000') < v.body.indexOf('Reason:'), v.body)
})

// --- 23 Dec B2-A: lineup rows cancelled with the event ----------------------
test('B2-A1: active performances are cancelled; direct-pay step -> CANCELLED; cash buy-in paid -> refund DUE', () => {
  const r = planPerformanceCancellations([
    { id: 'free', directPayStatus: null, compensationType: 'FREE' },
    { id: 'await', directPayStatus: 'AWAITING_PAYMENT', compensationType: 'BUY_IN', buyInAmount: 500 },
    { id: 'cash', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 500 },
    { id: 'online', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 500, onlinePaymentId: 'pay_1', onlineAmountPaise: 50000 },
  ])
  assert.deepEqual(r.updates, [
    { id: 'free', directPayStatus: null, directRefundStatus: null },
    { id: 'await', directPayStatus: 'CANCELLED', directRefundStatus: null },
    { id: 'cash', directPayStatus: 'CANCELLED', directRefundStatus: 'DUE' },
    { id: 'online', directPayStatus: 'CANCELLED', directRefundStatus: null },
  ])
  assert.deepEqual(r.onlineRefundIds, ['online'])
  assert.deepEqual(r.buyInRefunds, { count: 1, paise: 50000 })
})
test('B2-A6: an artist who already withdrew is left alone and never refunded by the event cancel', () => {
  const r = planPerformanceCancellations([
    { id: 'gone', cancelledAt: NOW, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', compensationType: 'BUY_IN', onlinePaymentId: 'pay_2', onlineAmountPaise: 50000, onlineRefundStatus: null },
    { id: 'refunding', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', onlinePaymentId: 'pay_3', onlineAmountPaise: 30000, onlineRefundStatus: 'FAILED' },
  ])
  assert.deepEqual(r.updates.map((u) => u.id), ['refunding'])
  assert.deepEqual(r.onlineRefundIds, [])
  assert.deepEqual(r.buyInRefunds, { count: 0, paise: 0 })
})

// --- B4 C (23 Dec): auto-cancel by the system ------------------------------
test('B4 C: a system cancel never says the organiser or a host cancelled', () => {
  const ev = { id: 'e1', title: 'Open Mic', dateLabel: '24 Dec 2026', reason: 'No venue was confirmed in time.' }
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
  const a = cancellationMessage({ kind: 'audience', userId: 'u', bookingId: 'b' }, ev, inr, 'system')
  assert.equal(a.body, 'Open Mic on 24 Dec 2026 was cancelled automatically. Your seats are released. Reason: No venue was confirmed in time.')
  for (const n of [
    { kind: 'audience' as const, userId: 'u', bookingId: 'b' },
    { kind: 'venueOwner' as const, userId: 'o', venueBookingId: 'v', refundDue: 0, venueName: 'Hall' },
    { kind: 'artist' as const, userId: 'x', applicationId: 'p' },
  ]) {
    const m = cancellationMessage(n, ev, inr, 'system')
    assert.doesNotMatch(m.body, /organiser|host/i)
    assert.match(m.body, /No venue was confirmed in time\./)
  }
})

test('B8: a row confirmed by a carried buy-in refunds the earlier payment, never a cash DUE', () => {
  const r = planPerformanceCancellations([
    { id: 'A', cancelledAt: NOW, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', compensationType: 'BUY_IN', onlinePaymentId: 'pay_A', onlineAmountPaise: 9900, onlineRefundStatus: null },
    { id: 'B', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 99, buyInCarriedFromId: 'A' },
  ])
  assert.deepEqual(r.updates, [{ id: 'B', directPayStatus: 'CANCELLED', directRefundStatus: null }])
  assert.deepEqual(r.onlineRefundIds, ['B'])
  assert.deepEqual(r.buyInRefunds, { count: 1, paise: 9900 })
})
test('B8: carried + difference paid online -> both payments counted once in the popup', () => {
  const r = planPerformanceCancellations([
    { id: 'A', cancelledAt: NOW, cancelledBy: 'ARTIST', directPayStatus: 'CANCELLED', compensationType: 'BUY_IN', onlinePaymentId: 'pay_A', onlineAmountPaise: 9900 },
    { id: 'B', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 149, buyInCarriedFromId: 'A', onlinePaymentId: 'pay_B', onlineAmountPaise: 5000 },
  ])
  assert.deepEqual(r.onlineRefundIds, ['B'])
  assert.deepEqual(r.buyInRefunds, { count: 1, paise: 14900 })
})
test('B8: earlier payment already refunding -> not counted again', () => {
  const r = planPerformanceCancellations([
    { id: 'A', cancelledAt: NOW, cancelledBy: 'ARTIST', compensationType: 'BUY_IN', onlinePaymentId: 'pay_A', onlineAmountPaise: 9900, onlineRefundStatus: 'PENDING' },
    { id: 'B', directPayStatus: 'CONFIRMED', compensationType: 'BUY_IN', buyInAmount: 99, buyInCarriedFromId: 'A' },
  ])
  assert.deepEqual(r.onlineRefundIds, [])
  assert.deepEqual(r.buyInRefunds, { count: 0, paise: 0 })
})

// One 7-day rule (24 Dec 2026) - cancelling the whole event: the organiser
// paid the venue and the artist fees, so it is the payer cancelling.
test('refund-7: venue paid by the organiser -> DUE at 8 and 7 India days, no refund at 6 (noRefund, owner told)', () => {
  const at = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000)
  for (const [days, due] of [[8, true], [7, true], [6, false]] as const) {
    const plan = planEventCancellation({ status: 'APPROVED' }, [], [vb('v', { directPayStatus: 'CONFIRMED', fromDate: at(days) })], [], { now: NOW })
    assert.ok(plan.ok && !plan.noop)
    if (!plan.ok || plan.noop) return
    assert.equal(plan.venueBookings[0].directRefundStatus, due ? 'DUE' : null, `${days} days`)
    assert.equal(plan.venueBookings[0].refundDue, due ? 7500 : 0)
    assert.equal(!!plan.venueBookings[0].noRefund, !due)
    const notice = plan.notices.find((n) => n.kind === 'venueOwner')!
    const msg = cancellationMessage(notice, { id: 'e', title: 'Gig', dateLabel: '1 Jan', reason: 'Weather is bad today' }, (n: number) => `₹${n}`, 'organiser')
    if (due) assert.match(msg.body, /A full refund of ₹7500 is due/)
    else assert.match(msg.body, /No refund is due: the organiser cancelled less than 7 days before the date\./)
  }
})

test('refund-7: artist fee paid in cash/UPI -> DUE at 7+ days, nothing at 6; buy-in always DUE', () => {
  const at = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000)
  const row = (id: string, compensationType: string) => ({ id, cancelledAt: null, cancelledBy: null, directPayStatus: 'CONFIRMED', compensationType, buyInAmount: compensationType === 'BUY_IN' ? 500 : null })
  for (const [days, feeDue] of [[8, true], [7, true], [6, false]] as const) {
    const r = planPerformanceCancellations([row('fee', 'PAID'), row('buy', 'BUY_IN')], { eventDate: at(days), now: NOW })
    assert.equal(r.updates.find((u) => u.id === 'fee')!.directRefundStatus, feeDue ? 'DUE' : null, `fee ${days}`)
    assert.equal(r.updates.find((u) => u.id === 'buy')!.directRefundStatus, 'DUE', `buy-in ${days}`)
  }
})

// Batch 4 A2 item 4 - the automatic cancel must not say "Cancelled by the organiser".
test('autoCancelData: system cancel writes autoCancelledAt = now; the organiser cancel leaves it unset', () => {
  const now = new Date('2026-12-25T10:00:00.000Z')
  assert.deepEqual(autoCancelData('system', now), { status: 'CANCELLED', autoCancelledAt: now })
  assert.deepEqual(autoCancelData('organiser', now), { status: 'CANCELLED' })
})

test('public page: only a cancelled event with autoCancelledAt reads as automatic', () => {
  assert.equal(eventAutoCancelled({ status: 'CANCELLED', autoCancelledAt: '2026-12-25T10:00:00.000Z' }), true)
  assert.equal(eventAutoCancelled({ status: 'CANCELLED', autoCancelledAt: null }), false)
  assert.equal(eventAutoCancelled({ status: 'APPROVED', autoCancelledAt: '2026-12-25T10:00:00.000Z' }), false)
  assert.equal(AUTO_CANCELLED_LINE_EN, 'Cancelled automatically: no venue was confirmed in time.')
})

test('cards: automatic only when cancelledBy is ORGANISER and cancelledAt equals the event autoCancelledAt', () => {
  const auto = '2026-12-25T10:00:00.000Z'
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ORGANISER', cancelledAt: auto }, auto), true)
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ORGANISER', cancelledAt: new Date(auto) }, new Date(auto)), true)
  // The organiser cancelled this booking earlier: its own line stays.
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ORGANISER', cancelledAt: '2026-12-20T10:00:00.000Z' }, auto), false)
  // Cancelled by the venue owner / the artist: their own line.
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'VENUE_OWNER', cancelledAt: auto }, auto), false)
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ARTIST', cancelledAt: auto }, auto), false)
  // The organiser's own event cancel (autoCancelledAt null).
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ORGANISER', cancelledAt: auto }, null), false)
  assert.equal(rowCancelledAutomatically({ cancelledBy: 'ORGANISER', cancelledAt: null }, auto), false)
})

test('cancelEvent uses autoCancelData in the flip, the screens read the flag, the APIs send it', () => {
  const f = (x: string) => readFileSync(new URL(`../${x}`, import.meta.url), 'utf8')
  assert.match(f('src/lib/event-cancel.server.ts'), /status: \{ not: 'CANCELLED' \} \}, data: autoCancelData\(by, now\) \}\)/)
  assert.match(f('src/app/(public)/events/[id]/page.tsx'), /auto: eventAutoCancelled\(event\)/)
  assert.match(f('src/app/(public)/events/[id]/EventDetailClientPage.tsx'), /cancelled\.auto \? tr\.eventDetailPage\.cancelledAutomatically/)
  assert.match(f('src/components/dashboard/DirectPayBookings.tsx'), /rowCancelledAutomatically\(b, b\.event\?\.autoCancelledAt\)/)
  assert.match(f('src/components/dashboard/PerformanceDirectPay.tsx'), /rowCancelledAutomatically\(p, p\.event\.autoCancelledAt\)/)
  assert.match(f('src/app/api/venue-bookings/direct-pay/route.ts'), /autoCancelledAt: evById\.get\(b\.eventId\)!\.autoCancelledAt/)
  assert.match(f('src/app/api/performances/direct-pay/route.ts'), /autoCancelledAt: p\.event\.autoCancelledAt/)
  for (const lang of ['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'de', 'fr', 'es']) {
    assert.match(f(`src/lib/i18n/dictionaries/${lang}.ts`), /cancelledAutomatically: "[^"]+"/, lang)
  }
})

console.log(`\n${passed} passed`)
