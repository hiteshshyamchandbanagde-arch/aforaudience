// BUG-2612-019 part B - the payer's "UPI reference (optional)" accepted
// "Gdcguytgjjhgddfg". Regression shape: on origin/qa src/lib/utr.ts does not
// exist, so this fails; on the branch it passes.
//
//   npx tsx scripts/utr.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { utrHint, normalizeUtr } from '../src/lib/utr'
import en from '../src/lib/i18n/dictionaries/en'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('empty / missing -> empty', () => {
  assert.equal(utrHint(''), 'empty')
  assert.equal(utrHint('   '), 'empty')
  assert.equal(utrHint(null), 'empty')
  assert.equal(utrHint(undefined), 'empty')
})

test('12 digits -> ok', () => {
  assert.equal(utrHint('123456789012'), 'ok')
})

test('12 digits with spaces -> ok (spaces stripped)', () => {
  assert.equal(utrHint(' 1234 5678 9012 '), 'ok')
  assert.equal(normalizeUtr(' 1234 5678 9012 '), '123456789012')
})

test('letters -> unusual', () => {
  assert.equal(utrHint('Gdcguytgjjhgddfg'), 'unusual')
  assert.equal(utrHint('ABC'), 'unusual')
})

test('wrong length -> unusual', () => {
  assert.equal(utrHint('12345'), 'unusual')
  assert.equal(utrHint('1234567890123'), 'unusual')
  assert.equal(utrHint('12345678901'), 'unusual')
})

// UPI_REQUIRED pointed at "your profile"; the UPI setting lives in Account Settings.
const UPI_REQUIRED = 'Add your UPI ID in Account Settings first, or accept as cash only.'
test('UPI_REQUIRED says Account Settings (API routes + en dictionary)', () => {
  assert.equal(en.venueDirectPay.upiRequired, UPI_REQUIRED)
  for (const f of ['src/app/api/venue-bookings/[id]/route.ts', 'src/app/api/venue-booking-requests/[id]/route.ts']) {
    const src = readFileSync(f, 'utf8')
    assert.ok(src.includes(`'${UPI_REQUIRED}'`), f)
    assert.ok(!src.includes('in your profile first'), f)
  }
})

console.log(`\n${passed} passed`)
