// Nightly fix 23 Dec 2026 (nightly run 51202822333) - the Indic dictionaries'
// payment strings (R1-R4, H3, S1: Razorpay Connect / online pay / UPI) must not
// leave an English word in Latin script, apart from brand and payment names
// that stay Latin on every Indian app. The hi/mr "no English UI strings"
// e2e checks (dashboard-i18n-organiser/-venue) caught "Payouts" in
// razorpayPay.connectLink ("Payouts में Razorpay जोड़ें") on QA with
// FLAG_RAZORPAY_CONNECT ON; this unit test catches it without a deploy.
//
//   npx tsx scripts/i18n-payment-latin.test.ts
import assert from 'node:assert/strict'
import hi from '../src/lib/i18n/dictionaries/hi'
import mr from '../src/lib/i18n/dictionaries/mr'
import bn from '../src/lib/i18n/dictionaries/bn'
import gu from '../src/lib/i18n/dictionaries/gu'
import kn from '../src/lib/i18n/dictionaries/kn'
import ml from '../src/lib/i18n/dictionaries/ml'
import ta from '../src/lib/i18n/dictionaries/ta'
import te from '../src/lib/i18n/dictionaries/te'

const INDIC: Record<string, unknown> = { hi, mr, bn, gu, kn, ml, ta, te }

// Namespaces added for the payment work (R1-R4, H3, S1).
const NAMESPACES = ['razorpayPay', 'audienceUpi']

// Latin words allowed in an Indic string: brand / payment names and
// placeholders' literal parts. Same spirit as PROPER_NOUNS in the
// dashboard-i18n specs.
const ALLOWED = new Set(['Razorpay', 'AforAudience', 'AFA', 'UPI', 'ID', 'QR', 'UTR', 'GPay', 'PhonePe', 'Paytm', 'BHIM', 'KYC', 'OTP', 'GST', 'name', 'bank', 'okaxis'])

function flatten(tree: unknown, prefix = ''): [string, string][] {
  if (typeof tree === 'string') return [[prefix, tree]]
  if (!tree || typeof tree !== 'object') return []
  return Object.entries(tree as Record<string, unknown>).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k))
}

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const offenders: string[] = []
for (const [locale, dict] of Object.entries(INDIC)) {
  for (const ns of NAMESPACES) {
    const tree = (dict as Record<string, unknown>)[ns]
    for (const [key, value] of flatten(tree, ns)) {
      const text = value.replace(/\{[^}]*\}/g, ' ')
      for (const word of text.match(/[A-Za-z]{3,}/g) ?? []) {
        if (!ALLOWED.has(word)) offenders.push(`${locale} ${key}: "${word}" in "${value}"`)
      }
    }
  }
}

test('Indic payment strings keep no English word in Latin script (brand/payment names aside)', () => {
  assert.deepEqual(offenders, [])
})

test('razorpayPay.connectLink no longer says "Payouts" in any Indic locale (regression, nightly 23 Dec)', () => {
  for (const [locale, dict] of Object.entries(INDIC)) {
    const link = ((dict as Record<string, Record<string, string>>).razorpayPay ?? {}).connectLink
    assert.ok(link, `${locale} has razorpayPay.connectLink`)
    assert.ok(!/Payouts/.test(link), `${locale} connectLink: ${link}`)
    assert.ok(link.includes('Razorpay'), `${locale} connectLink keeps the Razorpay name: ${link}`)
  }
})

console.log(`\n${passed} passed`)
