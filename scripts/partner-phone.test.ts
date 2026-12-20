// BUG-2612-018 part B - self-test: partners (venue owner, organiser,
// artist) must have a phone to apply, and a number can be saved without an
// OTP only while SMS OTP is off. Regression shape: on origin/qa
// partnerPhoneRequirement / savePhoneWithoutOtpDecision don't exist and the
// apply routes don't gate, so this fails; passes on the branch.
//
//   npx tsx scripts/partner-phone.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

let passed = 0
let failed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    passed++
    console.log(`ok - ${name}`)
  } catch (e) {
    failed++
    console.log(`not ok - ${name}\n${(e as Error).message}`)
  }
}

const ROOT = join(__dirname, '..')
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')
const ON = { smsOtpEnabled: true }
const OFF = { smsOtpEnabled: false }

async function main() {
  const gate = (await import('../src/lib/phone-gate')) as Record<string, unknown>
  const addPhone = (await import('../src/lib/add-phone')) as Record<string, unknown>

  await test('partnerPhoneRequirement exists', () => {
    assert.equal(typeof gate.partnerPhoneRequirement, 'function')
  })
  const req = gate.partnerPhoneRequirement as
    | ((u: { phone?: string | null; isVerified: boolean }, s: { smsOtpEnabled: boolean }) => { ok: boolean; reason?: string })
    | undefined
  if (req) {
    await test('SMS ON: no phone -> NO_PHONE', () => {
      assert.deepEqual(req({ phone: null, isVerified: false }, ON), { ok: false, reason: 'NO_PHONE' })
      assert.deepEqual(req({ phone: '', isVerified: true }, ON), { ok: false, reason: 'NO_PHONE' })
      assert.deepEqual(req({ isVerified: true }, ON), { ok: false, reason: 'NO_PHONE' })
    })
    await test('SMS ON: phone but unverified -> NOT_VERIFIED', () => {
      assert.deepEqual(req({ phone: '+917000000501', isVerified: false }, ON), { ok: false, reason: 'NOT_VERIFIED' })
    })
    await test('SMS ON: verified phone -> ok', () => {
      assert.deepEqual(req({ phone: '+917000000501', isVerified: true }, ON), { ok: true })
    })
    await test('SMS OFF: no phone -> NO_PHONE (a number is still required)', () => {
      assert.deepEqual(req({ phone: null, isVerified: false }, OFF), { ok: false, reason: 'NO_PHONE' })
      assert.deepEqual(req({ phone: '   ', isVerified: false }, OFF), { ok: false, reason: 'NO_PHONE' })
    })
    await test('SMS OFF: unverified phone -> ok (verification impossible)', () => {
      assert.deepEqual(req({ phone: '+917000000501', isVerified: false }, OFF), { ok: true })
    })
  }
  await test('PHONE_REQUIRED body has the code and the partner message', () => {
    const body = gate.PHONE_REQUIRED_BODY as { code: string; error: string } | undefined
    assert.ok(body, 'PHONE_REQUIRED_BODY missing')
    assert.equal(body.code, 'PHONE_REQUIRED')
    assert.match(body.error, /Venue owners, organisers and artists need a mobile number/)
  })

  for (const f of [
    'src/app/api/venue-owners/apply/route.ts',
    'src/app/api/organisers/apply/route.ts',
    'src/app/api/artists/apply/route.ts',
  ]) {
    await test(`${f} refuses 403 PHONE_REQUIRED via partnerPhoneRequirement before creating anything`, () => {
      const src = read(f)
      const check = src.search(/partnerPhoneRequirement\(user, await getPlatformSettings\(\)\)/)
      const refuse = src.search(/NextResponse\.json\(PHONE_REQUIRED_BODY, \{ status: 403 \}\)/)
      const create = src.search(/prisma\.\$transaction\(/)
      assert.ok(check >= 0, 'partnerPhoneRequirement not called')
      assert.ok(refuse > check, '403 PHONE_REQUIRED missing after the check')
      assert.ok(create > refuse, 'gate must run before the create transaction')
    })
  }

  await test('savePhoneWithoutOtpDecision exists', () => {
    assert.equal(typeof addPhone.savePhoneWithoutOtpDecision, 'function')
  })
  const save = addPhone.savePhoneWithoutOtpDecision as
    | ((i: { sessionUserId: string; phone: string | null; existingOwnerId: string | null; smsOn: boolean }) => string)
    | undefined
  if (save) {
    const base = { sessionUserId: 'u1', phone: '+917000000501', existingOwnerId: null, smsOn: false }
    await test('save without OTP: SMS ON -> SMS_ON (404, OTP path only), checked first', () => {
      assert.equal(save({ ...base, smsOn: true }), 'SMS_ON')
      assert.equal(save({ ...base, smsOn: true, phone: null, existingOwnerId: 'u2' }), 'SMS_ON')
    })
    await test('save without OTP: SMS OFF, free valid number -> ok', () => {
      assert.equal(save(base), 'ok')
      assert.equal(save({ ...base, existingOwnerId: 'u1' }), 'ok')
    })
    await test('save without OTP: invalid -> INVALID_PHONE, taken -> PHONE_IN_USE', () => {
      assert.equal(save({ ...base, phone: null }), 'INVALID_PHONE')
      assert.equal(save({ ...base, existingOwnerId: 'u2' }), 'PHONE_IN_USE')
    })
  }

  await test('maskIndianMobile: +91 98xxx xx690, passthrough, empty -> null', () => {
    const mask = addPhone.maskIndianMobile as ((p: string | null | undefined) => string | null) | undefined
    assert.equal(typeof mask, 'function', 'maskIndianMobile missing')
    if (!mask) return
    assert.equal(mask('+919876543690'), '+91 98xxx xx690')
    assert.equal(mask('9876543690'), '+91 98xxx xx690')
    assert.equal(mask('+14155550100'), '+14155550100')
    assert.equal(mask(null), null)
    assert.equal(mask(''), null)
  })

  const ROUTE = 'src/app/api/users/me/phone/route.ts'
  await test(`${ROUTE}: session, decision, never sets isVerified, generic PHONE_IN_USE`, () => {
    assert.ok(existsSync(join(ROOT, ROUTE)), `${ROUTE} missing`)
    const src = read(ROUTE)
    assert.match(src, /if \(!userId\) return NextResponse\.json\(\{ error: 'Unauthorized' \}, \{ status: 401 \}\)/)
    assert.match(src, /savePhoneWithoutOtpDecision\(/)
    assert.match(src, /normaliseIndianMobile\(/)
    assert.match(src, /PHONE_IN_USE_BODY/)
    assert.doesNotMatch(src, /isVerified: true/, 'must never mark the phone verified')
    assert.match(src, /status: 404/)
  })

  await test('profile: Mobile row + phone step before each apply, PHONE_REQUIRED handled', () => {
    const src = read('src/app/profile/page.tsx')
    assert.match(src, /data-testid="profile-mobile-row"/)
    assert.match(src, /maskIndianMobile\(phone\)/)
    assert.match(src, /partnerPhoneRequirement\(\{ phone, isVerified: phoneVerified \}, \{ smsOtpEnabled: smsOn \}\)/)
    assert.equal((src.match(/data\?\.code === 'PHONE_REQUIRED'/g) ?? []).length, 3, 'all three apply handlers')
    for (const k of ['organiser', 'venue', 'artist']) assert.match(src, new RegExp(`renderPhoneStep\\('${k}'\\)`), k)
    assert.match(src, /mode=\{smsOn \? 'otp' : 'save'\}/)
  })

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}
main()
