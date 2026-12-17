// QA walkthrough 30 Nov 2026 (Hitesh) - after a pay-at-entry reservation the
// "You're going" screen never said the ₹ is paid at the door, and the
// ticket email listed it as "AMOUNT PAID" although nothing was paid.
// Regression shape: on origin/qa dueAtEntryAmount does not exist and the
// email has no "DUE AT ENTRY" branch, so this fails; on the branch it passes.
//
//   npx tsx scripts/pay-at-entry-due.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dueAtEntryAmount, dueAtEntryLine } from '../src/lib/pay-at-entry'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('dueAtEntryAmount: only AT_ENTRY with an amount above 0', () => {
  assert.equal(dueAtEntryAmount('AT_ENTRY', 400), 400)
  assert.equal(dueAtEntryAmount('AT_ENTRY', '200'), 200)
  assert.equal(dueAtEntryAmount('AT_ENTRY', 0), null)
  assert.equal(dueAtEntryAmount('AT_ENTRY', null), null)
  assert.equal(dueAtEntryAmount('ONLINE', 400), null)
  assert.equal(dueAtEntryAmount('NONE', 400), null)
  assert.equal(dueAtEntryAmount(undefined, 400), null)
})

test('dueAtEntryLine names the amount, the door and that AFA does not collect', () => {
  assert.equal(
    dueAtEntryLine(1400),
    "Pay ₹1,400 at entry — cash or UPI to the organiser. AforAudience doesn't collect this money."
  )
})

test('ticket email: AT_ENTRY shows "DUE AT ENTRY", not "AMOUNT PAID"', () => {
  const email = readFileSync('src/lib/email.ts', 'utf8')
  assert.match(email, /payAtEntry\?: boolean/)
  const due = email.indexOf('>DUE AT ENTRY<')
  const paid = email.indexOf('>AMOUNT PAID<')
  assert.ok(due > 0 && paid > due, 'the due-at-entry branch is checked before the amount-paid one')
  // BUG-2612-008 moved the decision into the shared ticketAmountLabel helper
  // (behaviour covered by scripts/ticket-amount-label.test.ts).
  assert.match(email.slice(email.lastIndexOf('ticketAmountLabel(', due), due), /ticketAmountLabel\(input\)\.label === 'DUE AT ENTRY'/)
  const delivery = readFileSync('src/lib/ticket-delivery.ts', 'utf8')
  assert.match(delivery, /payAtEntry: booking\.paymentMethod === 'AT_ENTRY'/)
})

test('"You\'re going" screen gets the due amount from the booking', () => {
  const api = readFileSync('src/app/api/bookings/[id]/route.ts', 'utf8')
  assert.match(api, /paymentMethod: booking\.paymentMethod/)
  const seats = readFileSync('src/app/(public)/events/[id]/seats/SeatSelectionClientPage.tsx', 'utf8')
  assert.match(seats, /dueAtEntry: dueAtEntryAmount\(b\.paymentMethod, b\.totalAmount\)/)
  assert.match(seats, /dueAtEntry=\{contributionMoment\.dueAtEntry\}/)
  const modal = readFileSync('src/components/ContributionMoment.tsx', 'utf8')
  assert.match(modal, /data-afa-due-at-entry/)
  assert.match(modal, /dueAtEntryLine\(dueAtEntry\)/)
})

console.log(`\n${passed} passed`)
