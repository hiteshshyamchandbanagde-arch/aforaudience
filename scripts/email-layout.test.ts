// Email template step 1 (29 Nov 2026) - self-tests for the branded email
// layout in src/lib/email-layout.ts (pure, no DB). Run with tsx:
//
//   npx tsx scripts/email-layout.test.ts
import assert from 'node:assert/strict'
import { DEFAULT_TOKEN_VALUES, contrastRatio } from '../src/lib/design-tokens'
import {
  EMAIL_LAYOUT_TOKENS,
  emailFirstName,
  emailLayoutColorsFrom,
  emailLinkUrl,
  renderEmailLayout,
  renderEmailText,
  renderPasswordResetEmail,
  renderVerificationEmail,
  type EmailLayoutInput,
} from '../src/lib/email-layout'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

// The shipped token defaults, resolving one var() level (on-fill-solid).
function defaults<K extends string>(keys: readonly K[]): Record<K, string> {
  const out = {} as Record<K, string>
  for (const k of keys) {
    let v = DEFAULT_TOKEN_VALUES[k]
    const ref = v?.match(/^var\((--[a-z0-9-]+)\)$/)
    if (ref) v = DEFAULT_TOKEN_VALUES[ref[1]]
    assert.ok(v, `no default for ${k}`)
    out[k] = v
  }
  return out
}
const colors = emailLayoutColorsFrom(defaults(EMAIL_LAYOUT_TOKENS))
const URL = 'https://www.aforaudience.com/verify-email/?token=abc123'

const input: EmailLayoutInput = {
  subject: 'Subject',
  preheader: 'The preview line in the inbox.',
  heading: 'Hello <script>alert(1)</script>',
  bodyHtml: '<p>Body</p>',
  bodyText: ['Body'],
  cta: { label: 'Do it', url: URL },
  finePrint: 'Line one.\nLine two.',
  reason: 'You got this because of a test.',
}

const html = renderEmailLayout(input, colors)
const text = renderEmailText(input)

test('footer carries the legal entity line, CIN and info@', () => {
  assert.match(html, /<strong[^>]*>AforAudience<\/strong> is a product of <strong[^>]*>Shyamkasturi Productions Private Limited<\/strong>/)
  assert.ok(html.includes('Ravet, Pune, Maharashtra 412101, India &middot; CIN U59111PN2026PTC258638'))
  assert.ok(html.includes('Questions? Write to <a href="mailto:info@aforaudience.com"'))
  assert.ok(html.includes('You got this because of a test.'))
})

test('footer links are absolute www URLs with trailing slashes', () => {
  for (const href of ['https://www.aforaudience.com/', 'https://www.aforaudience.com/privacy/', 'https://www.aforaudience.com/terms/']) {
    assert.ok(html.includes(`href="${href}"`), href)
  }
})

test('CTA URL is in the button and as visible text', () => {
  const button = html.match(/<td align="center" bgcolor="[^"]+"[^>]*>\s*<a href="([^"]+)"[^>]*>Do it<\/a>/)
  assert.ok(button, 'table-based pill button not found')
  assert.equal(button[1], URL)
  assert.ok(html.includes(`>${URL}</a>`), 'URL not shown as visible text')
  assert.ok(html.includes('Button not working? Copy this link into your browser:'))
})

test('preheader is present and hidden', () => {
  assert.match(html, /<div style="display:none;[^"]*">The preview line in the inbox\./)
})

test('heading escapes <script>', () => {
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('Hello &lt;script&gt;alert(1)&lt;/script&gt;'))
})

test('email-safe document: light-only colour scheme, presentation tables, logo', () => {
  assert.ok(html.includes('<meta name="color-scheme" content="light only">'))
  assert.ok(html.includes('role="presentation" width="600"'))
  assert.ok(html.includes('<img src="https://www.aforaudience.com/icon-192x192.png" width="36" height="36" alt="AforAudience"'))
  assert.ok(html.includes('WHERE ART FINDS ITS CROWD'))
  assert.ok(!/var\(--/.test(html), 'a CSS custom property leaked into the email')
  assert.ok(!/<style|class=/.test(html), 'inline styles only')
})

test('small text colours hold 4.5:1 on their grounds (shipped defaults)', () => {
  const pairs: [string, string, string][] = [
    ['muted on body', colors.muted, colors.body],
    ['link on body', colors.link, colors.body],
    ['ink on body', colors.ink, colors.body],
    ['footer text on footer', colors.footerText, colors.footer],
    ['footer link on footer', colors.footerLink, colors.footer],
    ['tagline on header', colors.tagline, colors.header],
    ['button text on button', colors.buttonText, colors.button],
  ]
  for (const [where, fg, bg] of pairs) {
    const r = contrastRatio(fg, bg) ?? 0
    assert.ok(r >= 4.5, `${where}: ${fg} on ${bg} is ${r.toFixed(2)}:1`)
  }
})

test('plain-text version has heading, body, URL, fine print and footer', () => {
  assert.ok(text.includes('Hello <script>alert(1)</script>'))
  assert.ok(text.includes('Body'))
  assert.ok(text.includes(URL))
  assert.ok(text.includes('Line one.\nLine two.'))
  assert.ok(text.includes('AforAudience is a product of Shyamkasturi Productions Private Limited'))
  assert.ok(text.includes('CIN U59111PN2026PTC258638'))
  assert.ok(text.includes('info@aforaudience.com'))
  assert.ok(!/<[a-z]/i.test(text.replace('<script>alert(1)</script>', '')), 'HTML tag in text part')
})

test('emailLinkUrl adds the trailing slash and rewrites apex to www', () => {
  assert.equal(emailLinkUrl('verify-email', { token: 'abc' }, 'https://aforaudience.com'), 'https://www.aforaudience.com/verify-email/?token=abc')
  assert.equal(emailLinkUrl('/reset-password', { token: 'x' }, 'https://aforaudience.com/'), 'https://www.aforaudience.com/reset-password/?token=x')
  assert.equal(emailLinkUrl('verify-email', { token: 'abc' }, 'https://www.aforaudience.com'), 'https://www.aforaudience.com/verify-email/?token=abc')
})

test('emailLinkUrl leaves qa.aforaudience.com and localhost alone', () => {
  assert.equal(emailLinkUrl('verify-email', { token: 'abc' }, 'https://qa.aforaudience.com'), 'https://qa.aforaudience.com/verify-email/?token=abc')
  assert.equal(emailLinkUrl('reset-password', { token: 'a b' }, 'http://localhost:3000'), 'http://localhost:3000/reset-password/?token=a+b')
})

test('verification mail: copy, greeting, escaped address, text part', () => {
  const m = renderVerificationEmail('a&b@example.com', URL, 'Hitesh', colors)
  assert.equal(m.subject, 'Verify your AforAudience email')
  assert.ok(m.html.includes('Confirm your email, Hitesh</h1>'))
  assert.ok(m.html.includes("Welcome to AforAudience, Pune&#39;s home for live comedy, theatre, music, poetry and dance."))
  assert.ok(m.html.includes('Please confirm that <strong>a&amp;b@example.com</strong> is your email address'))
  assert.ok(m.html.includes('>Confirm my email</a>'))
  assert.ok(m.html.includes('This link expires in 24 hours. You can keep using your account in the meantime.<br>'))
  assert.ok(m.html.includes('One tap to confirm your email and finish setting up your AforAudience account.'))
  assert.ok(m.html.includes('You&#39;re receiving this one-time email because an AforAudience account was created with this address.'))
  assert.ok(m.text.includes(URL))
  assert.ok(m.text.includes('Please confirm that a&b@example.com is your email address'))
  assert.ok(renderVerificationEmail('x@example.com', URL, null, colors).html.includes('>Confirm your email</h1>'))
})

test('reset mail: copy and text part', () => {
  const m = renderPasswordResetEmail('x@example.com', 'https://qa.aforaudience.com/reset-password/?token=t', colors)
  assert.ok(m.html.includes('>Reset your password</h1>'))
  assert.ok(m.html.includes('We received a request to reset the password for <strong>x@example.com</strong>.'))
  assert.ok(m.html.includes('>Reset password</a>'))
  assert.ok(m.html.includes('This link expires in 1 hour.'))
  assert.ok(m.text.includes('https://qa.aforaudience.com/reset-password/?token=t'))
})

test('emailFirstName: first word of displayName, else username, else null', () => {
  assert.equal(emailFirstName('Hitesh Bangade', 'hitesh_99'), 'Hitesh')
  assert.equal(emailFirstName('  ', 'hitesh_99'), 'hitesh_99')
  assert.equal(emailFirstName(null, null), null)
})

console.log(`\n${passed} passed`)
