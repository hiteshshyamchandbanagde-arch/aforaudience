// BUG-2612-018 part A - self-test for src/lib/add-phone.ts (a user with no
// phone can add one by OTP). Regression shape: on origin/qa the module does
// not exist, so this fails; passes on the branch.
//
//   npx tsx scripts/add-phone.test.ts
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

async function main() {
  await test('src/lib/add-phone.ts exists', () => {
    assert.ok(existsSync(join(ROOT, 'src/lib/add-phone.ts')), 'src/lib/add-phone.ts missing')
  })
  if (!existsSync(join(ROOT, 'src/lib/add-phone.ts'))) return finish()

  const { addPhoneDecision, normaliseIndianMobile, ADD_PHONE_MAX_REQUESTS_PER_DAY } = await import('../src/lib/add-phone')
  const base = { sessionUserId: 'u1', phone: '+917000000501', existingOwnerId: null, smsOn: true, recentRequests: 0 }

  await test('normalise: register format and common pastes', () => {
    assert.equal(normaliseIndianMobile('8261081811'), '+918261081811')
    assert.equal(normaliseIndianMobile('82610 81811'), '+918261081811')
    assert.equal(normaliseIndianMobile('+91 82610-81811'), '+918261081811')
    assert.equal(normaliseIndianMobile('918261081811'), '+918261081811')
    assert.equal(normaliseIndianMobile('08261081811'), '+918261081811')
  })
  await test('normalise: bad numbers are invalid', () => {
    for (const bad of ['', '12345', '82610818111', '+14155550100', 'abcdefghij', null, undefined, 42]) {
      assert.equal(normaliseIndianMobile(bad as unknown), null, `accepted ${String(bad)}`)
    }
  })
  await test('free number -> ok', () => {
    assert.equal(addPhoneDecision(base), 'ok')
  })
  await test('number owned by another user -> PHONE_IN_USE', () => {
    assert.equal(addPhoneDecision({ ...base, existingOwnerId: 'u2' }), 'PHONE_IN_USE')
  })
  await test('same user re-adding own number -> ok', () => {
    assert.equal(addPhoneDecision({ ...base, existingOwnerId: 'u1' }), 'ok')
  })
  await test('SMS OTP off -> SMS_OFF (before anything else)', () => {
    assert.equal(addPhoneDecision({ ...base, smsOn: false, existingOwnerId: 'u2', phone: null }), 'SMS_OFF')
  })
  await test('5 requests ok, 6th -> TOO_MANY', () => {
    assert.equal(ADD_PHONE_MAX_REQUESTS_PER_DAY, 5)
    assert.equal(addPhoneDecision({ ...base, recentRequests: 4 }), 'ok')
    assert.equal(addPhoneDecision({ ...base, recentRequests: 5 }), 'TOO_MANY')
  })
  await test('bad number -> INVALID_PHONE', () => {
    assert.equal(addPhoneDecision({ ...base, phone: normaliseIndianMobile('123') }), 'INVALID_PHONE')
  })
  await test('in-use check does not reveal the owner', () => {
    const src = readFileSync(join(ROOT, 'src/lib/add-phone.ts'), 'utf8')
    assert.match(src, /This number is linked to another account\. Sign in with it instead\./)
  })
  const { verifyNowAction, errorWithVerifyAction } = await import('../src/lib/phone-gate')
  await test('verifyNowAction: only for PHONE_NOT_VERIFIED, back to the current path', () => {
    assert.deepEqual(verifyNowAction({ code: 'PHONE_NOT_VERIFIED' }, 'Verify now', '/dashboard/venue/abc/edit?x=1'), {
      actionLabel: 'Verify now',
      href: '/verify-phone?next=%2Fdashboard%2Fvenue%2Fabc%2Fedit%3Fx%3D1',
    })
    assert.equal(verifyNowAction({ code: 'UPI_REQUIRED' }, 'Verify now', '/x'), undefined)
    assert.equal(verifyNowAction({}, 'Verify now', '/x'), undefined)
    assert.equal(verifyNowAction(null, 'Verify now', '/x'), undefined)
    const err = errorWithVerifyAction('nope', { code: 'PHONE_NOT_VERIFIED' }, 'Verify now', '/a')
    assert.equal(err.message, 'nope')
    assert.equal(err.toastAction?.href, '/verify-phone?next=%2Fa')
  })

  // Decision 4: every client caller of a gated endpoint offers "Verify now".
  const CLIENT_GATE_CALLERS = [
    'src/app/dashboard/venue/create/page.tsx',
    'src/app/dashboard/venue/[id]/edit/page.tsx',
    'src/app/dashboard/venue/[id]/page.tsx',
    'src/app/dashboard/organiser/events/create/page.tsx',
    'src/app/dashboard/organiser/events/[id]/edit/page.tsx',
    'src/app/dashboard/organiser/events/[id]/page.tsx',
    'src/app/dashboard/artist/events/page.tsx',
    'src/app/(public)/events/[id]/EventDetailClientPage.tsx',
    'src/app/dashboard/venue-requests/page.tsx',
    'src/app/dashboard/organiser/payouts/page.tsx',
  ]
  for (const f of CLIENT_GATE_CALLERS) {
    await test(`${f} turns a gate refusal into "Verify now"`, () => {
      const src = readFileSync(join(ROOT, f), 'utf8')
      assert.match(src, /\b(errorWithVerifyAction|verifyNowAction)\(/)
      assert.match(src, /tr\.addPhone\.verifyNowAction/)
      if (/errorWithVerifyAction\(/.test(src)) assert.match(src, /err\.toastAction/, 'catch must pass err.toastAction to the toast')
    })
  }

  await test('Toast supports an optional { actionLabel, href } action', () => {
    const src = readFileSync(join(ROOT, 'src/components/Toast.tsx'), 'utf8')
    assert.match(src, /showToast: \(message: string, kind\?: ToastKind, action\?: ToastAction\) => void/)
    assert.match(src, /href=\{t\.action\.href\}/)
  })

  finish()
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) process.exit(1)
}

main()
