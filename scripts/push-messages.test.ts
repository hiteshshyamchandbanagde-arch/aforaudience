// GEN-2612-021 / GEN-2612-020 - push wording names the person, the event
// and the amount. Regression shape: on origin/qa src/lib/push-messages.ts
// does not exist (the cancel push didn't exist; the first-sale push said
// "Someone just booked a ticket"), so this fails; on the branch it passes.
//
//   npx tsx scripts/push-messages.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  inr,
  seatsLabel,
  personName,
  amountNote,
  bookingSentence,
  buildSalesMilestonePush,
  buildBookingCancelledPush,
} from '../src/lib/push-messages'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('amounts use Indian digit grouping', () => {
  assert.equal(inr(198), '₹198')
  assert.equal(inr(123456), '₹1,23,456')
  assert.equal(inr(1999.6), '₹2,000')
})

test('seat counts are singular/plural', () => {
  assert.equal(seatsLabel(1), '1 seat')
  assert.equal(seatsLabel(2), '2 seats')
  assert.equal(seatsLabel(0), '0 seats')
})

test('person name: display name, then username, never blank', () => {
  assert.equal(personName({ displayName: ' Atul ', name: 'atul_k' }), 'Atul')
  assert.equal(personName({ displayName: '', name: 'atul_k' }), 'atul_k')
  assert.equal(personName(null), 'Someone')
})

test('amount note: at entry / paid / free', () => {
  assert.equal(amountNote(198, 'AT_ENTRY'), '(₹198 at entry)')
  assert.equal(amountNote(1500, 'RAZORPAY'), '(₹1,500 paid)')
  assert.equal(amountNote(0, 'AT_ENTRY'), '(free)')
})

const atul = { name: 'Atul', seats: 2, eventTitle: 'Radhe Open Mic Jan', totalAmount: 198, paymentMethod: 'AT_ENTRY' }

test('booking sentence matches the dispatch example', () => {
  assert.equal(bookingSentence(atul), 'Atul booked 2 seats for Radhe Open Mic Jan (₹198 at entry)')
})

test('sales milestone pushes say who, what and how much', () => {
  const first = buildSalesMilestonePush('first', atul, 'ev1')
  assert.equal(first.title, 'First ticket sold!')
  assert.equal(first.body, 'Atul booked 2 seats for Radhe Open Mic Jan (₹198 at entry).')
  assert.equal(first.url, '/dashboard/organiser/events/ev1/sales')
  assert.match(buildSalesMilestonePush('half', atul, 'ev1').body, /^Atul booked 2 seats .* Half your seats are sold\.$/)
  assert.match(buildSalesMilestonePush('soldOut', atul, 'ev1').body, /^Atul booked 2 seats .* Every seat is now taken\.$/)
  for (const k of ['first', 'half', 'soldOut'] as const) assert.doesNotMatch(buildSalesMilestonePush(k, atul, 'e').body, /Someone just|Your event/)
})

test('cancel push: name, seats, event, date, seats left; taps to Sales', () => {
  const m = buildBookingCancelledPush({ name: 'Atul', seats: 2, eventTitle: 'Radhe Open Mic Jan', dateLabel: 'Sat, 10 Jan', seatsLeft: 38, eventId: 'ev1' })
  assert.equal(m.title, 'Booking cancelled')
  assert.equal(m.body, 'Atul cancelled 2 seats for Radhe Open Mic Jan (Sat, 10 Jan). 38 seats left.')
  assert.equal(m.url, '/dashboard/organiser/events/ev1/sales')
  const one = buildBookingCancelledPush({ name: 'Atul', seats: 1, eventTitle: 'X', dateLabel: '', seatsLeft: 1, eventId: 'e' })
  assert.equal(one.body, 'Atul cancelled 1 seat for X. 1 seat left.')
  const noCap = buildBookingCancelledPush({ name: 'Atul', seats: 3, eventTitle: 'X', dateLabel: 'Sat, 10 Jan', seatsLeft: null, eventId: 'e' })
  assert.equal(noCap.body, 'Atul cancelled 3 seats for X (Sat, 10 Jan).')
})

test('every audience cancel path tells the organiser (after the response)', () => {
  const route = readFileSync('src/app/api/bookings/[id]/route.ts', 'utf8')
  // B4 part 2 (23 Dec): the call now also passes the venue / schedule change reason for the guests' push.
  assert.equal((route.match(/notifyOrganiserOfCancel\(id(\)|, venueChange \? fullRefundReason : null\))/g) || []).length, 4) // R2: + OAuth buyer-cancel path
  const helper = readFileSync('src/lib/booking-cancel-push.server.ts', 'utf8')
  assert.match(helper, /notifyAfterResponse\(/)
})

test('GEN-2612-020 audit: no vague push wording left in the senders', () => {
  const files: Record<string, RegExp[]> = {
    'src/lib/ticket-delivery.ts': [/Someone just booked a ticket/, /Your event is completely sold out/, /Your event has sold 50%/],
    'src/app/api/reviews/route.ts': [/'Someone rated your performance\.'/, /'A new review came in\.'/],
    'src/app/api/applications/route.ts': [/`An artist applied to perform/],
    'src/app/api/events/[id]/tour-lineup/route.ts': [/added you to a Tour stop/],
    'src/app/api/bookings/[id]/companions/route.ts': [/for an upcoming show/],
  }
  for (const [file, banned] of Object.entries(files)) {
    const src = readFileSync(file, 'utf8')
    for (const re of banned) assert.doesNotMatch(src, re, `${file} still has ${re}`)
  }
  // B6 item 8 (23 Dec) - delivery now sends buildTicketSalePush on every sale (milestones set its title).
  assert.match(readFileSync('src/lib/ticket-delivery.ts', 'utf8'), /buildTicketSalePush\(kind, facts, eventId\)/)
})

console.log(`\n${passed} passed`)
