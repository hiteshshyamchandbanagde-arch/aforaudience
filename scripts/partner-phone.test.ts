// BUG-2612-018 part B - self-test: partners (venue owner, organiser,
// artist) must have a VERIFIED phone to apply, whatever the SMS OTP setting
// (Hitesh, 22 Dec). No unverified save path exists. Regression shape: on
// origin/qa partnerPhoneRequirement doesn't exist and the apply routes don't
// gate, so this fails; passes on the branch.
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
    await test('SMS OFF: unverified phone is NOT enough -> SMS_UNAVAILABLE (22 Dec, no fallback)', () => {
      assert.deepEqual(req({ phone: '+917000000501', isVerified: false }, OFF), { ok: false, reason: 'SMS_UNAVAILABLE' })
    })
    await test('SMS OFF: no phone -> SMS_UNAVAILABLE', () => {
      assert.deepEqual(req({ phone: null, isVerified: false }, OFF), { ok: false, reason: 'SMS_UNAVAILABLE' })
      assert.deepEqual(req({ phone: '   ', isVerified: true }, OFF), { ok: false, reason: 'SMS_UNAVAILABLE' })
    })
    await test('SMS OFF: already-verified phone -> ok', () => {
      assert.deepEqual(req({ phone: '+917000000501', isVerified: true }, OFF), { ok: true })
    })
  }
  await test('PHONE_REQUIRED body has the code and the partner message', () => {
    const body = gate.PHONE_REQUIRED_BODY as { code: string; error: string } | undefined
    assert.ok(body, 'PHONE_REQUIRED_BODY missing')
    assert.equal(body.code, 'PHONE_REQUIRED')
    assert.match(body.error, /need a verified mobile number/)
  })
  await test('SMS OFF refusal: PHONE_VERIFICATION_UNAVAILABLE with the blocker copy', () => {
    const pick = gate.partnerPhoneRefusalBody as ((r: string) => { code: string; error: string }) | undefined
    assert.equal(typeof pick, 'function', 'partnerPhoneRefusalBody missing')
    if (!pick) return
    const off = pick('SMS_UNAVAILABLE')
    assert.equal(off.code, 'PHONE_VERIFICATION_UNAVAILABLE')
    assert.equal(off.error, 'Phone verification is temporarily unavailable. Please try again later or contact us.')
    assert.equal(pick('NO_PHONE').code, 'PHONE_REQUIRED')
    assert.equal(pick('NOT_VERIFIED').code, 'PHONE_REQUIRED')
  })
  await test('verifiedPhoneOrNull: admin sees the number only when verified', () => {
    const v = gate.verifiedPhoneOrNull as ((u: { phone?: string | null; isVerified?: boolean | null }) => string | null) | undefined
    assert.equal(typeof v, 'function', 'verifiedPhoneOrNull missing')
    if (!v) return
    assert.equal(v({ phone: '+917000000501', isVerified: true }), '+917000000501')
    assert.equal(v({ phone: '+917000000501', isVerified: false }), null)
    assert.equal(v({ phone: null, isVerified: true }), null)
    assert.equal(v({ phone: ' ', isVerified: true }), null)
  })

  for (const f of [
    'src/app/api/venue-owners/apply/route.ts',
    'src/app/api/organisers/apply/route.ts',
    'src/app/api/artists/apply/route.ts',
  ]) {
    await test(`${f} refuses 403 via partnerPhoneRequirement before creating anything`, () => {
      const src = read(f)
      const check = src.search(/partnerPhoneRequirement\(user, await getPlatformSettings\(\)\)/)
      const refuse = src.search(/NextResponse\.json\(partnerPhoneRefusalBody\(phoneCheck\.reason\), \{ status: 403 \}\)/)
      const create = src.search(/prisma\.\$transaction\(/)
      assert.ok(check >= 0, 'partnerPhoneRequirement not called')
      assert.ok(refuse > check, '403 PHONE_REQUIRED missing after the check')
      assert.ok(create > refuse, 'gate must run before the create transaction')
    })
  }

  await test('no unverified save path: savePhoneWithoutOtpDecision is gone', () => {
    assert.equal(addPhone.savePhoneWithoutOtpDecision, undefined)
  })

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

  await test('no unverified save path: POST /api/users/me/phone is removed, AddPhoneCard has no save mode', () => {
    assert.equal(existsSync(join(ROOT, 'src/app/api/users/me/phone/route.ts')), false, 'route must be deleted')
    const card = read('src/components/AddPhoneCard.tsx')
    assert.doesNotMatch(card, /'\/api\/users\/me\/phone'/)
    assert.doesNotMatch(card, /mode=|'save'/)
  })

  await test('profile: Mobile row + verify step before each apply, both 403 codes handled, SMS-off blocker', () => {
    const src = read('src/app/profile/page.tsx')
    assert.match(src, /data-testid="profile-mobile-row"/)
    assert.match(src, /maskIndianMobile\(phone\)/)
    // 24 Dec - the check moved behind the /api/users/me load gate
    // (src/lib/partner-apply-gate.ts); it still runs partnerPhoneRequirement.
    assert.match(src, /partnerApplyDecision\(phoneFactsRef\.current\)/)
    assert.match(read('src/lib/partner-apply-gate.ts'), /partnerPhoneRequirement\(facts, \{ smsOtpEnabled: true \}\)\.ok \? 'go' : 'step'/)
    for (const k of ['organiser', 'venue', 'artist']) {
      assert.match(src, new RegExp(`renderPhoneStep\\('${k}'\\)`), k)
      assert.match(src, new RegExp(`phoneRefusal\\(res\\.status, data, '${k}'\\)`), `${k} handler maps the 403`)
    }
    assert.match(src, /data\?\.code === 'PHONE_VERIFICATION_UNAVAILABLE'/)
    assert.match(src, /tr\.addPhone\.verificationUnavailable/)
    assert.doesNotMatch(src, /mode=\{/, 'no save-number mode left')
  })

  await test('admin approvals: API sends verifiedPhoneOrNull, UI shows it on both lists', () => {
    const api = read('src/app/api/admin/approvals/route.ts')
    assert.match(api, /verifiedPhone: verifiedPhoneOrNull\(\{ phone, isVerified \}\)/)
    assert.match(api, /organisers: organisers\.map\(withPhone\), venueOwners: venueOwners\.map\(withPhone\)/)
    const ui = read('src/app/dashboard/admin/feedback/page.tsx')
    assert.match(ui, /<ApprovalPhone phone=\{o\.user\.verifiedPhone\} \/>/)
    assert.match(ui, /<ApprovalPhone phone=\{v\.user\.verifiedPhone\} \/>/)
  })

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}
main()
