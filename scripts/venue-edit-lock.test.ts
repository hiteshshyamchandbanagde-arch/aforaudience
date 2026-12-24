// Batch 3 item 1 (decided 23 Dec 2026) - self-tests for src/lib/venue-edit-lock.ts:
// editing date / start / end / venue after the venue owner accepted, per
// state, plus the PATCH wiring (409 before any write). Fails on origin/qa:
// the rule file does not exist there.
//   npx tsx scripts/venue-edit-lock.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  bookingLockState,
  venueEditLockState,
  changedScheduleFields,
  venueEditDecision,
  VENUE_PAID_LOCKED,
  VENUE_PAID_LOCKED_MESSAGE,
  VENUE_REAPPROVAL_CONFIRM,
  VENUE_REAPPROVAL_WARNING,
  reapprovalFields,
  reapprovalConfirmBody,
  reapprovalPush,
  REAPPROVAL_RESET,
} from '../src/lib/venue-edit-lock'
import { pendingHireUpdate, isAwaitingAcceptance } from '../src/lib/venue-hire-snapshot'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('states: request not answered / none = open; accepted not paid; paid (confirmed, marked paid, paid online)', () => {
  assert.equal(venueEditLockState([]), 'open')
  assert.equal(venueEditLockState(null), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: null }), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }), 'accepted_unpaid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', onlinePaidAt: new Date() }), 'paid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'PAID_MARKED' }), 'paid')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'CONFIRMED' }), 'paid')
  assert.equal(bookingLockState({ status: 'CONFIRMED', directPayStatus: null }), 'paid')
  assert.equal(bookingLockState({ status: 'CONFIRMED', directPayStatus: 'CONFIRMED' }), 'paid')
})

test('a cancelled / declined / expired booking never locks (owner cancelled after paying included)', () => {
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: 'CONFIRMED', cancelledBy: 'VENUE_OWNER', confirmedAt: new Date() }), 'open')
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: null, cancelledBy: 'VENUE_OWNER' }), 'open')
  assert.equal(bookingLockState({ status: 'CANCELLED', directPayStatus: 'EXPIRED' }), 'open')
  assert.equal(bookingLockState({ status: 'REFUNDED', directPayStatus: 'CONFIRMED' }), 'open')
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'CANCELLED' }), 'open')
  // online refund running on an unpaid step: cancelled, not locked
  assert.equal(bookingLockState({ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', onlineRefundStatus: 'PENDING' }), 'open')
})

test('event state = strongest of its bookings', () => {
  assert.equal(venueEditLockState([{ status: 'CANCELLED', directPayStatus: 'CONFIRMED' }, { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }]), 'accepted_unpaid')
  assert.equal(venueEditLockState([{ status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' }, { status: 'CONFIRMED' }]), 'paid')
})

const cur = { date: new Date('2026-12-30T00:00:00.000Z'), startTime: '19:00', endTime: '21:00', venueId: 'v1' }

test('re-sent unchanged values are not a change (date as ISO or day string, same times, same venue)', () => {
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-30', startTime: '19:00', endTime: '21:00', nextVenueId: 'v1' }), [])
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-30T00:00:00.000Z' }), [])
  assert.deepEqual(changedScheduleFields(cur, {}), [])
  assert.deepEqual(changedScheduleFields(cur, { date: '', startTime: '' }), [])
})

test('real changes are named', () => {
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-31' }), ['date'])
  assert.deepEqual(changedScheduleFields(cur, { startTime: '19:30' }), ['startTime'])
  assert.deepEqual(changedScheduleFields(cur, { endTime: '22:00' }), ['endTime'])
  assert.deepEqual(changedScheduleFields(cur, { nextVenueId: 'v2' }), ['venue'])
  assert.deepEqual(changedScheduleFields(cur, { date: '2026-12-31', startTime: '20:00', endTime: '22:00', nextVenueId: 'v2' }), ['date', 'startTime', 'endTime', 'venue'])
})

test('decision per state', () => {
  assert.deepEqual(venueEditDecision('open', ['date'], false), { kind: 'ok' })
  assert.deepEqual(venueEditDecision('paid', [], false), { kind: 'ok' }, 'other fields stay editable')
  assert.deepEqual(venueEditDecision('accepted_unpaid', [], false), { kind: 'ok' })
  const locked = venueEditDecision('paid', ['startTime'], true)
  assert.equal(locked.kind, 'locked')
  if (locked.kind === 'locked') {
    assert.equal(locked.status, 409)
    assert.equal(locked.body.code, VENUE_PAID_LOCKED)
    assert.equal(locked.body.error, VENUE_PAID_LOCKED_MESSAGE)
    assert.deepEqual(locked.body.fields, ['startTime'])
  }
  assert.deepEqual(venueEditDecision('accepted_unpaid', ['date'], false), { kind: 'confirm', fields: ['date'] })
  assert.deepEqual(venueEditDecision('accepted_unpaid', ['date'], true), { kind: 'reapprove', fields: ['date'] })
})

test('PATCH /api/events/[id]: the paid lock answers 409 before any write', () => {
  const src = readFileSync(new URL('../src/app/api/events/[id]/route.ts', import.meta.url), 'utf8')
  const patch = src.slice(src.indexOf('export async function PATCH'))
  const lock = patch.indexOf("venueLock.kind === 'locked'")
  assert.ok(lock > 0, 'lock check present')
  for (const write of ['prisma.$transaction(', '.update(', '.updateMany(', '.create(', '.delete(']) {
    const at = patch.indexOf(write)
    if (at >= 0) assert.ok(lock < at, `lock before the first ${write}`)
  }
})

test('re-approval: only date / times send it back; one popup carries the refund offer too', () => {
  assert.deepEqual(reapprovalFields(['date', 'venue', 'endTime']), ['date', 'endTime'])
  assert.deepEqual(reapprovalFields(['venue']), [])
  const offer = { code: 'SCHEDULE_REFUND_CONFIRM', count: 3 }
  assert.deepEqual(reapprovalConfirmBody(['date'], offer), { error: VENUE_REAPPROVAL_WARNING, code: VENUE_REAPPROVAL_CONFIRM, fields: ['date'], scheduleRefund: offer })
  assert.equal(reapprovalConfirmBody(['date'], null).scheduleRefund, null)
  assert.equal(VENUE_REAPPROVAL_WARNING, 'This sends the booking back to the venue owner for approval.')
})

test('re-approval reset = awaiting acceptance (deadline cleared), re-priced by the new-request code', () => {
  assert.deepEqual(REAPPROVAL_RESET, { status: 'PENDING', directPayStatus: null, expiresAt: null })
  const accepted = { status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT', agreedRateType: 'HOURLY' as const, durationHours: 2, snapshotHourlyRate: 1000, amount: 2000 }
  const venue = { rateType: 'HOURLY' as const, hourlyRate: 1000, dailyRate: null, minDurationHours: null }
  assert.equal(pendingHireUpdate(accepted, venue, '19:00', '22:00'), null, 'while accepted the request code does not touch it')
  const reset = { ...accepted, ...REAPPROVAL_RESET }
  assert.equal(isAwaitingAcceptance(reset), true)
  assert.deepEqual(pendingHireUpdate(reset, venue, '19:00', '22:00'), { durationHours: 3, snapshotHourlyRate: 1000, agreedRateType: 'HOURLY', amount: 3000 })
})

test('owner push names the old and the new date and time', () => {
  const p = reapprovalPush({ eventTitle: 'Mic Night', oldWhen: '30 Dec 2026, 19:00-21:00', newWhen: '31 Dec 2026, 20:00-22:00' })
  assert.match(p.body, /Mic Night moved from 30 Dec 2026, 19:00-21:00 to 31 Dec 2026, 20:00-22:00/)
  assert.equal(p.url, '/dashboard/venue/bookings')
})

test('PATCH: confirm 409 and slot check before any write; re-approval inside the event transaction; owner push after', () => {
  const src = readFileSync(new URL('../src/app/api/events/[id]/route.ts', import.meta.url), 'utf8')
  const patch = src.slice(src.indexOf('export async function PATCH'))
  const tx = patch.indexOf('prisma.$transaction(')
  const confirm = patch.indexOf('reapprovalConfirmBody(reapproveFields, scheduleGate)')
  const gate = patch.indexOf('if (scheduleGate) return')
  const slot = patch.indexOf('reapprovalSlotConflict(')
  assert.ok(confirm > 0 && confirm < gate, 'one popup: re-approval answer (with the offer) comes before the refund-only answer')
  assert.ok(slot > 0 && slot < tx, 'slot check before the transaction')
  const apply = patch.indexOf('applyReapproval(tx,')
  const txEnd = patch.indexOf('return saved')
  assert.ok(apply > tx && apply < txEnd, 're-approval inside the event transaction')
  assert.ok(patch.indexOf('notifyReapproval(') > txEnd, 'push after the commit')
  const server = readFileSync(new URL('../src/lib/venue-reapproval.server.ts', import.meta.url), 'utf8')
  assert.match(server, /where: \{ id: r\.id, status: 'PENDING', directPayStatus: 'AWAITING_PAYMENT' \}/)
})

test('edit form: paid locks the four fields with the note; one popup sends both confirms', () => {
  const page = readFileSync(new URL('../src/app/dashboard/organiser/events/[id]/edit/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /const venuePaidLocked = event\?\.venueEditLock === 'paid'/)
  assert.equal((page.match(/disabled=\{venuePaidLocked\}/g) || []).length, 4, 'date, start, end, venue')
  assert.match(page, /data-afa-venue-paid-locked/)
  assert.match(page, /pre\?\.code === 'VENUE_REAPPROVAL_CONFIRM'/)
  assert.match(page, /send\(\{ confirmVenueReapproval: true, \.\.\.\(offer \? \{ confirmScheduleRefund: true \} : \{\}\) \}\)/)
  assert.match(page, /if \(!ok\) return\n\s+if \(offer\) refundConfirmed = true/)
  const owner = readFileSync(new URL('../src/app/api/events/[id]/owner/route.ts', import.meta.url), 'utf8')
  assert.match(owner, /venueEditLock, venueLost/)
})

console.log(`\n${passed} passed`)
