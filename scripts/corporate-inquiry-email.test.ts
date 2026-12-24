// Batch 3 item 5 (24 Dec) - regression test: the corporate inquiry mail
// interpolated the public form's input into HTML unescaped, so a sender
// could inject markup into the artist's inbox, and a line break in the
// company name went into the subject. Adapted from feat/email-template-1
// (8f6c1d5a). On origin/qa src/lib/corporate-inquiry-email.ts does not exist
// and email.ts builds the mail inline, so this fails there.
//   npx tsx scripts/corporate-inquiry-email.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { corporateInquirySubject, oneLineSubject, renderCorporateInquiryEmailHtml as render, type CorporateInquiry } from '../src/lib/corporate-inquiry-email'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const hostile: CorporateInquiry = {
  companyName: '<b>Evil Corp</b>',
  contactName: '<script>alert(1)</script>',
  contactEmail: 'x"onmouseover="alert(1)@example.com',
  contactPhone: '<img src=x onerror=alert(1)>',
  eventType: '<i>Gala</i>',
  city: '<u>Pune</u>',
  message: 'Hi <script>steal()</script> & bye',
}

test('every user value comes out escaped', () => {
  const html = render('<em>Artist</em>', hostile)
  for (const raw of ['<b>', '<script>', '<img', '<i>Gala', '<u>', '<em>', '"onmouseover']) {
    assert.ok(!html.includes(raw), `raw ${raw} in the HTML`)
  }
  assert.ok(html.includes('<strong>&lt;b&gt;Evil Corp&lt;/b&gt;</strong>'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('Hi &lt;script&gt;steal()&lt;/script&gt; &amp; bye'))
  assert.ok(html.includes('Hi &lt;em&gt;Artist&lt;/em&gt;,'))
})

test('look unchanged: same structure, optional rows dropped when empty', () => {
  const html = render('Asha', { ...hostile, companyName: 'Acme', contactName: 'Ravi', contactEmail: 'r@acme.in', contactPhone: null, eventType: null, city: null, message: null })
  assert.ok(html.includes('<li><strong>Contact:</strong> Ravi (r@acme.in)</li>'))
  assert.ok(!html.includes('Event type:') && !html.includes('City:') && !html.includes('Message:'))
})

test('subject: plain text, line breaks kept out', () => {
  assert.equal(corporateInquirySubject(hostile), 'New corporate booking inquiry from <b>Evil Corp</b>')
  assert.equal(corporateInquirySubject({ ...hostile, companyName: 'Acme\r\nBcc: x@evil.test' }), 'New corporate booking inquiry from Acme Bcc: x@evil.test')
  assert.equal(oneLineSubject('a\nb c\td'), 'a b c d')
})

test('email.ts sends the escaped renderer and one-line subjects everywhere', () => {
  const src = readFileSync('src/lib/email.ts', 'utf8')
  assert.match(src, /html: renderCorporateInquiryEmailHtml\(artistName, inquiry\)/)
  assert.match(src, /subject: corporateInquirySubject\(inquiry\)/)
  assert.ok(!/\$\{inquiry\./.test(src), 'no raw inquiry value interpolated in email.ts')
  assert.match(src, /href="\$\{escapeHtml\(resetUrl\)\}"/)
  assert.match(src, /href="\$\{escapeHtml\(verifyUrl\)\}"/)
  assert.match(src, /subject: oneLineSubject\(`You're in! \$\{input\.eventTitle\}`\)/)
  assert.match(src, /subject: oneLineSubject\(msg\.title\)/)
})

console.log(`\n${passed} passed`)
