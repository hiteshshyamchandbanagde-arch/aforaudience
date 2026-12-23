// B6 item 8 - organiser pushes: one for every ticket sale, showing ticket
// sales without the AforAudience fee; the cancel push says the refund.
//
//   npx tsx scripts/organiser-sale-push.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildBookingCancelledPush, buildTicketSalePush } from '../src/lib/push-messages'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const atul = { name: 'Atul', seats: 2, eventTitle: 'Radhe Open Mic Jan', totalAmount: 430, ticketSales: 400, paymentMethod: 'RAZORPAY' }

test('every sale: "Ticket sales: ₹400" without the fee', () => {
  const p = buildTicketSalePush(null, atul, 'ev1')
  assert.equal(p.title, 'Ticket sold')
  assert.equal(p.body, 'Atul booked 2 seats for Radhe Open Mic Jan. Ticket sales: ₹400.')
  assert.doesNotMatch(p.body, /430/)
  assert.equal(p.url, '/dashboard/organiser/events/ev1/sales')
})

test('milestones keep their title and tail', () => {
  assert.equal(buildTicketSalePush('first', atul, 'ev1').title, 'First ticket sold!')
  assert.match(buildTicketSalePush('soldOut', atul, 'ev1').body, /Ticket sales: ₹400\. Every seat is now taken\.$/)
})

test('pay at entry and free bookings', () => {
  assert.match(buildTicketSalePush(null, { ...atul, paymentMethod: 'AT_ENTRY' }, 'e').body, /Ticket sales: ₹400 at entry\.$/)
  assert.match(buildTicketSalePush(null, { ...atul, totalAmount: 0, ticketSales: 0 }, 'e').body, /Free booking\.$/)
})

test('cancel push includes the refund amount', () => {
  const base = { name: 'Atul', seats: 2, eventTitle: 'Radhe', dateLabel: 'Sat, 10 Jan', seatsLeft: 38, eventId: 'ev1' }
  assert.equal(buildBookingCancelledPush({ ...base, refundAmount: 400 }).body, 'Atul cancelled 2 seats for Radhe (Sat, 10 Jan). Refund: ₹400. 38 seats left.')
  assert.match(buildBookingCancelledPush({ ...base, refundAmount: 0 }).body, /No refund\./)
  assert.doesNotMatch(buildBookingCancelledPush({ ...base, refundAmount: null }).body, /[Rr]efund/)
})

test('delivery sends a push on every sale; cancel push reads the refund', () => {
  const del = readFileSync(new URL('../src/lib/ticket-delivery.ts', import.meta.url), 'utf8')
  assert.match(del, /await sendPushToUser\(organiserUserId, buildTicketSalePush\(kind, facts, eventId\)\)/)
  assert.doesNotMatch(del, /if \(kind\) await sendPushToUser/)
  assert.match(del, /ticketSales: Number\(booking\.subtotalAmount\)/)
  const cancel = readFileSync(new URL('../src/lib/booking-cancel-push.server.ts', import.meta.url), 'utf8')
  assert.match(cancel, /refundAmount: booking\.totalAmount > 0/)
})

console.log(`\n${passed} passed`)
