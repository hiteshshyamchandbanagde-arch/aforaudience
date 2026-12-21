// BUG-2612-028 - ticket delivery state (src/lib/ticket-delivery-state.ts):
// deliveredAt is set only when the email really went; the You're-going
// screen says "emailed" only then. Plus a source check that a PDF
// failure no longer aborts the email.
//
//   npx tsx scripts/ticket-delivery-state.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DELIVERY_SENDING, deliveryClaimWhere, deliveryResult, ticketEmailNoteKey } from '../src/lib/ticket-delivery-state'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const now = new Date('2026-12-21T12:00:00Z')

test('claim: not delivered, no attempt in flight (NULL-safe OR)', () => {
  assert.deepEqual(deliveryClaimWhere('b1'), {
    id: 'b1',
    deliveredAt: null,
    OR: [{ deliveryError: null }, { deliveryError: { not: DELIVERY_SENDING } }],
  })
})

test('sent with PDF -> delivered, no error', () => {
  assert.deepEqual(deliveryResult({ sent: true, pdfError: null }, now), { deliveredAt: now, deliveryError: null })
})

test('sent without PDF -> delivered, note kept', () => {
  const r = deliveryResult({ sent: true, pdfError: 'WinAnsi cannot encode "न" (0x0928)' }, now)
  assert.equal(r.deliveredAt, now)
  assert.match(r.deliveryError!, /^Emailed without PDF: WinAnsi/)
})

test('send threw -> not delivered, reason recorded', () => {
  const r = deliveryResult({ sent: false, pdfError: null, sendError: 'rate limited' }, now)
  assert.equal(r.deliveredAt, null)
  assert.equal(r.deliveryError, 'Email send failed: rate limited')
})

test('send skipped (no key / test address) -> not delivered', () => {
  const r = deliveryResult({ sent: false, pdfError: null }, now)
  assert.equal(r.deliveredAt, null)
  assert.match(r.deliveryError!, /^Email not sent/)
})

test('long reasons are capped at 500 chars', () => {
  const r = deliveryResult({ sent: false, pdfError: null, sendError: 'x'.repeat(900) }, now)
  assert.equal(r.deliveryError!.length, 500)
})

test('screen note: emailed only when deliveredAt is set', () => {
  assert.equal(ticketEmailNoteKey(now), 'emailedTicketNote')
  assert.equal(ticketEmailNoteKey('2026-12-21T12:00:00Z'), 'emailedTicketNote')
  assert.equal(ticketEmailNoteKey(null), 'emailTicketShortlyNote')
  assert.equal(ticketEmailNoteKey(undefined), 'emailTicketShortlyNote')
})

test('deliverTicket: a PDF failure does not return before the email is sent', () => {
  const src = readFileSync('src/lib/ticket-delivery.ts', 'utf8')
  const pdfAt = src.indexOf('generateTicketPdf(ticketData)')
  const sendAt = src.indexOf('sendTicketEmail({')
  assert.ok(pdfAt > 0 && sendAt > pdfAt)
  assert.doesNotMatch(src.slice(pdfAt, sendAt), /return\b/, 'no early return between PDF generation and the email')
  assert.doesNotMatch(src, /data:\s*\{\s*deliveredAt:\s*new Date\(\)/, 'the claim must not mark the booking delivered up front')
})

console.log(`\n${passed} passed`)
