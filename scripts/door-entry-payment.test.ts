// B7 FIX-1 (Hitesh, 23 Dec) - pay at the door: whoever enters first, buyer
// or guest, pays for the whole booking. Pure rule + sales + cancel block,
// and the routes wired to it.
//
//   npx tsx scripts/door-entry-payment.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PAYMENT_DUE, USED_AT_DOOR_MESSAGE, cancelBlockedAtDoor, dueAtDoorNote, entryAmount, entryPayStep, entryPaidTime,
} from '../src/lib/door-entry-payment'
import { buyerDoorDecision, guestDoorDecision } from '../src/lib/guest-seat'
import { classifySale, splitSales } from '../src/lib/sales-split'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const AT = '2026-12-23T15:19:00.000Z' // 20:49 IST
const unpaid = { paymentMethod: 'AT_ENTRY', totalAmount: 1000, entryPaidAt: null, checkedInAt: null }

// A tiny in-memory booking under "the row lock": calls run one after the other.
function door() {
  const st = { ...unpaid, entryPaidAt: null as string | null, checkedInAt: null as string | null, guests: [null, null] as (string | null)[], seats: 3, status: 'CONFIRMED' }
  const guestsIn = () => st.guests.filter(Boolean).length
  function scan(who: 'buyer' | number, confirmPaid: boolean) {
    const s = { bookingStatus: st.status, seats: st.seats, bookingCheckedInAt: st.checkedInAt, guestsIn: guestsIn(), acceptedGuests: st.guests.length }
    const d = who === 'buyer' ? buyerDoorDecision(s) : guestDoorDecision({ ...s, guestCheckedInAt: st.guests[who] })
    if (!d.ok) return { refused: d.reason }
    const step = entryPayStep(st, { guestsIn: guestsIn(), guestInTimes: st.guests, confirmPaid })
    if (step.kind === 'due') return { due: step.amount }
    if (step.kind === 'record') st.entryPaidAt = AT
    if (who === 'buyer') st.checkedInAt = AT
    else st.guests[who] = AT
    return { in: true, step: step.kind }
  }
  return { st, scan, guestsIn }
}

test('free and online bookings: no payment step', () => {
  assert.deepEqual(entryPayStep({ ...unpaid, paymentMethod: 'RAZORPAY' }, { guestsIn: 0, confirmPaid: false }), { kind: 'none' })
  assert.deepEqual(entryPayStep({ ...unpaid, totalAmount: 0 }, { guestsIn: 0, confirmPaid: false }), { kind: 'none' })
  assert.equal(entryAmount({ paymentMethod: 'NONE', totalAmount: 0 }), 0)
})

test('buyer first: due with the full amount, nobody checked in; Paid records once and lets in', () => {
  const d = door()
  assert.deepEqual(d.scan('buyer', false), { due: 1000 })
  assert.equal(d.st.checkedInAt, null)
  assert.equal(d.st.entryPaidAt, null)
  assert.deepEqual(d.scan('buyer', true), { in: true, step: 'record' })
  assert.equal(d.st.entryPaidAt, AT)
  // the guests after that: let in normally, already paid
  assert.deepEqual(d.scan(0, false), { in: true, step: 'alreadyPaid' })
})

test('guest first: the guest pays for all seats; the buyer after is let in, already paid', () => {
  const d = door()
  assert.deepEqual(d.scan(1, false), { due: 1000 })
  assert.equal(d.guestsIn(), 0)
  assert.deepEqual(d.scan(1, true), { in: true, step: 'record' })
  assert.deepEqual(d.scan('buyer', false), { in: true, step: 'alreadyPaid' })
  assert.deepEqual(d.scan(0, false), { in: true, step: 'alreadyPaid' })
})

test('re-scan: an already-in person is refused, not asked to pay again', () => {
  const d = door()
  d.scan('buyer', true)
  assert.deepEqual(d.scan('buyer', false), { refused: 'ALREADY_CHECKED_IN' })
  assert.deepEqual(d.scan('buyer', true), { refused: 'ALREADY_CHECKED_IN' })
})

test('refused before payment: cancelled booking never reaches the payment step', () => {
  const d = door()
  d.st.status = 'CANCELLED'
  assert.deepEqual(d.scan('buyer', false), { refused: 'CANCELLED' })
  assert.deepEqual(d.scan(0, false), { refused: 'CANCELLED' })
  d.st.status = 'PENDING'
  assert.deepEqual(d.scan(0, true), { refused: 'NOT_CONFIRMED' })
  assert.equal(d.st.entryPaidAt, null)
})

test('two phones at once (serialised by the row lock): paid recorded once, seats never exceeded', () => {
  const d = door()
  const a = d.scan('buyer', true)
  const b = d.scan(0, true)
  assert.deepEqual(a, { in: true, step: 'record' })
  assert.deepEqual(b, { in: true, step: 'alreadyPaid' })
  d.scan(1, true)
  assert.ok(d.guestsIn() + (d.st.checkedInAt ? 1 : 0) <= d.st.seats)
  // a full 2-seat booking refuses the 3rd before payment
  const s = { bookingStatus: 'CONFIRMED', seats: 1, bookingCheckedInAt: AT, guestsIn: 0, acceptedGuests: 1, guestCheckedInAt: null }
  assert.equal(guestDoorDecision(s).ok, false)
})

test('old rows: a booking checked in before this change counts as paid (no prompt for guests)', () => {
  const old = entryPayStep({ ...unpaid, checkedInAt: AT }, { guestsIn: 0, confirmPaid: false })
  assert.equal(old.kind, 'alreadyPaid')
  assert.equal(new Date((old as { at: Date }).at).toISOString(), AT)
  const step = entryPayStep(unpaid, { guestsIn: 1, guestInTimes: [AT, null], confirmPaid: false })
  assert.equal(step.kind, 'alreadyPaid')
  assert.equal(new Date(entryPaidTime(unpaid, [AT]) as Date).toISOString(), AT)
})

test('sales: AT_ENTRY with entryPaidAt is Collected once, even if the buyer is later marked no-show', () => {
  const row = (over: Record<string, unknown>) => ({ status: 'CONFIRMED', paymentMethod: 'AT_ENTRY', attendance: 'RESERVED', entryPaidAt: null, subtotalAmount: 980, bookingFeeAmount: 20, ...over })
  assert.equal(classifySale(row({})), 'due')
  assert.equal(classifySale(row({ entryPaidAt: AT })), 'collected')
  assert.equal(classifySale(row({ entryPaidAt: AT, attendance: 'NO_SHOW' })), 'collected')
  assert.equal(classifySale(row({ attendance: 'ATTENDED' })), 'collected') // old rows
  assert.equal(classifySale(row({ attendance: 'NO_SHOW' })), 'noShow')
  const s = splitSales([row({ entryPaidAt: AT, attendance: 'NO_SHOW' }), row({})])
  assert.deepEqual([s.collected, s.dueAtEntry, s.noShow], [1000, 1000, 0])
})

test('cancel block: paid at the door or any guest in -> "Already used at the door"', () => {
  assert.equal(cancelBlockedAtDoor({ entryPaidAt: AT }, 0), USED_AT_DOOR_MESSAGE)
  assert.equal(cancelBlockedAtDoor({ checkedInAt: AT }, 0), USED_AT_DOOR_MESSAGE)
  assert.equal(cancelBlockedAtDoor({}, 1), USED_AT_DOOR_MESSAGE)
  assert.equal(cancelBlockedAtDoor({ entryPaidAt: null, checkedInAt: null }, 0), null)
  const cancel = read('src/app/api/bookings/[id]/route.ts')
  const at = cancel.indexOf('cancelBlockedAtDoor(booking, guestsIn)')
  assert.ok(at > 0, 'the buyer cancel route checks the door')
  assert.ok(at < cancel.indexOf('computeRefund(') || cancel.indexOf('computeRefund(') < 0 || at < cancel.lastIndexOf("status: 'CANCELLED'"), 'checked before any cancel write')
})

test('before arrival note: amount, seats and whoever-enters-first', () => {
  assert.equal(dueAtDoorNote(unpaid, 2), '₹1,000 for 2 seats is due at the door. Whoever enters first pays for everyone.')
  assert.equal(dueAtDoorNote({ paymentMethod: 'RAZORPAY', totalAmount: 1000 }, 2), null)
})

test('rule 9 is wired: guest card, accept question, guest PDF and buyer ticket/PDF', () => {
  const tickets = read('src/app/tickets/page.tsx')
  assert.match(tickets, /data-afa-guest-due-at-door/)
  assert.match(tickets, /acceptGoingTemplate : tr\.common\.confirmAcceptTag\) \+ doorNote\(tag\.dueAtDoor, tr, ' '\)/)
  assert.match(tickets, /data-afa-buyer-due-at-door/)
  assert.match(read('src/app/api/companions/mine/route.ts'), /dueAtDoor: dueAtDoor\(/)
  assert.match(read('src/app/api/companions/[tagId]/ticket/route.ts'), /doorNote: b\.entryPaidAt \? null : dueAtDoorNote\(/)
  assert.match(read('src/app/api/bookings/[id]/ticket/route.ts'), /doorNote: booking\.entryPaidAt/)
  assert.match(read('src/lib/ticket-pdf.ts'), /if \(t\.doorNote\)/)
})

test('the routes run the payment step under the row lock, after the refusals', () => {
  const route = read('src/app/api/events/[id]/checkin/route.ts')
  const comp = read('src/app/api/events/[id]/checkin/companion/route.ts')
  for (const src of [route, comp]) {
    assert.match(src, /entryPayStep\(/)
    assert.match(src, /entryPaid === true/)
    assert.match(src, /PAYMENT_DUE/)
    assert.match(src, /entryPaidAt: now, entryPaidByUserId: (user\.id|userId)/)
    assert.ok(src.includes('FOR UPDATE'))
  }
  // refusal decided first: the payment step only runs after `if (!d.ok) return`
  // (batch 3 item 2: the door-release step sits between the two)
  assert.equal(route.match(/if \(!d\.ok\) return \{[^}]*\}\n[\s\S]{0,400}?const step = await entryStep\(tx/g)?.length, 2)
  assert.match(comp, /if \(!d\.ok\) return \{[^}]*\}\n[\s\S]{0,900}const step = entryPayStep\(/)
  assert.equal(PAYMENT_DUE, 'PAYMENT_DUE')
})

console.log(`\n${passed} passed`)
