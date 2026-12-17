// MSG91 OTP mobile format: MSG91's v5 OTP API takes the number with the
// country code and NO leading "+" (91XXXXXXXXXX). Msg91OtpProvider.send()
// used to post "+91…", which MSG91 does not accept. Run with tsx:
//
//   npx tsx scripts/msg91-mobile.test.ts
//
// Fails on origin/qa (src/lib/msg91.ts / toMsg91Mobile missing) and passes
// once send() formats the number through toMsg91Mobile.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { toMsg91Mobile } from '../src/lib/msg91'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ok: Array<[string, string]> = [
  ['+919876543210', '919876543210'],
  ['9876543210', '919876543210'],
  ['919876543210', '919876543210'],
  ['098765 43210', '919876543210'],
  ['+91 98765-43210', '919876543210'],
]
for (const [input, expected] of ok) {
  test(`${JSON.stringify(input)} -> ${expected}`, () => {
    assert.equal(toMsg91Mobile(input), expected)
  })
}

for (const bad of ['12345', '+14155550123', '', '+91', 'abcdefghij', '91987654321x']) {
  test(`${JSON.stringify(bad)} throws`, () => {
    assert.throws(() => toMsg91Mobile(bad), /MSG91/)
  })
}

test('Msg91OtpProvider.send() uses toMsg91Mobile, never "+91"', () => {
  const src = readFileSync(path.join(__dirname, '..', 'src', 'lib', 'otp.ts'), 'utf8')
  assert.match(src, /mobile:\s*toMsg91Mobile\(phone\)/)
  assert.doesNotMatch(src, /`\+91\$\{phone\}`/)
})

console.log(`\n${passed} passed`)
