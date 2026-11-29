// Email template step 1 (29 Nov 2026) - regression test: the corporate
// inquiry mail interpolated the public form's input into HTML unescaped,
// so a sender could inject markup into the artist's inbox. Run with tsx:
//
//   npx tsx scripts/corporate-inquiry-email.test.ts
//
// Imports the pure renderer from src/lib/email-layout.ts (email.ts builds a
// Prisma client on import, and CI's self-tests have no DB). On origin/qa
// the renderer does not exist, so this fails there; that is the bug.
import assert from 'node:assert/strict'
import * as layout from '../src/lib/email-layout'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

type Render = (artistName: string, inquiry: layout.CorporateInquiry) => string
const render = (layout as { renderCorporateInquiryEmailHtml?: Render }).renderCorporateInquiryEmailHtml

const hostile: layout.CorporateInquiry = {
  companyName: '<b>Evil Corp</b>',
  contactName: '<script>alert(1)</script>',
  contactEmail: 'x"onmouseover="alert(1)@example.com',
  contactPhone: '<img src=x onerror=alert(1)>',
  eventType: '<i>Gala</i>',
  city: '<u>Pune</u>',
  message: 'Hi <script>steal()</script> & bye',
}

test('the renderer is exported', () => {
  assert.equal(typeof render, 'function', 'renderCorporateInquiryEmailHtml is not exported')
})

test('every user value comes out escaped', () => {
  const html = render!('<em>Artist</em>', hostile)
  for (const raw of ['<b>', '<script>', '<img', '<i>Gala', '<u>', '<em>', '"onmouseover']) {
    assert.ok(!html.includes(raw), `raw ${raw} in the HTML`)
  }
  assert.ok(html.includes('<strong>&lt;b&gt;Evil Corp&lt;/b&gt;</strong>'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('Hi &lt;script&gt;steal()&lt;/script&gt; &amp; bye'))
  assert.ok(html.includes('Hi &lt;em&gt;Artist&lt;/em&gt;,'))
})

test('look unchanged: same structure, optional rows dropped when empty', () => {
  const html = render!('Asha', { ...hostile, companyName: 'Acme', contactName: 'Ravi', contactEmail: 'r@acme.in', contactPhone: null, eventType: null, city: null, message: null })
  assert.ok(html.includes('<li><strong>Contact:</strong> Ravi (r@acme.in)</li>'))
  assert.ok(!html.includes('Event type:') && !html.includes('City:') && !html.includes('Message:'))
})

test('subject stays plain text (no escaping)', () => {
  assert.equal(layout.corporateInquirySubject(hostile), 'New corporate booking inquiry from <b>Evil Corp</b>')
})

console.log(`\n${passed} passed`)
