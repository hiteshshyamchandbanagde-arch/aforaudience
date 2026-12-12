// OTP safety guard (T6, Hitesh 12 Dec): tests must never send an OTP to a
// real number. Outside Production (Vercel Preview, development, local) the
// OTP provider is always the mock, unless OTP_PROVIDER=msg91 AND the phone is
// listed in SMS_TEST_ALLOWLIST. Production keeps the fail-safe
// `OTP_PROVIDER ?? "msg91"`. On 11 Dec a branch deploy with OTP_PROVIDER
// unset sent real SMS because both src/lib/otp.ts and the OTP request route
// used `?? "msg91"` everywhere. Run with tsx:
//
//   npx tsx scripts/otp-provider-guard.test.ts
//
// Fails on origin/qa (resolveOtpProviderName missing, route has its own
// inline OTP_PROVIDER check) and passes once both use the one resolver.
// global fetch is stubbed: no real MSG91 call is ever made.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// src/lib/prisma.ts throws at import without DATABASE_URL. The pool is lazy
// (no query is run here), so a dummy URL is enough and nothing connects.
process.env.DATABASE_URL ??= 'postgresql://user:pass@127.0.0.1:1/none'

const ENV_KEYS = ['VERCEL_ENV', 'OTP_PROVIDER', 'SMS_TEST_ALLOWLIST', 'MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID'] as const
type EnvCase = Partial<Record<(typeof ENV_KEYS)[number], string>>

function setEnv(env: EnvCase) {
  for (const key of ENV_KEYS) {
    if (env[key] === undefined) delete process.env[key]
    else process.env[key] = env[key]
  }
}

// Every fetch is recorded; an MSG91 call fails the case unless it allows one.
let fetchCalls: Array<{ url: string; body: string }> = []
let allowMsg91 = false
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)
  fetchCalls.push({ url, body: String(init?.body ?? '') })
  if (url.includes('control.msg91.com') && !allowMsg91) {
    throw new Error(`unexpected real MSG91 call: ${url}`)
  }
  return new Response('{"type":"success"}', { status: 200 })
}) as typeof fetch

let passed = 0
async function test(name: string, env: EnvCase, fn: () => Promise<void> | void, opts: { msg91?: boolean } = {}) {
  setEnv(env)
  fetchCalls = []
  allowMsg91 = !!opts.msg91
  try {
    await fn()
  } catch (err) {
    console.error(`not ok - ${name}`)
    throw err
  }
  passed++
  console.log(`ok - ${name}`)
}

const ALLOWED = '+919890831785'
const OTHER = '+919000000001'
const ALLOWLIST = ` ${ALLOWED} , +919000000099 `
const KEYS = { MSG91_AUTH_KEY: 'test-key', MSG91_TEMPLATE_ID: 'test-template' }

async function main() {
  const otp = await import('../src/lib/otp')
  const resolve = otp.resolveOtpProviderName
  assert.equal(typeof resolve, 'function', 'src/lib/otp.ts must export resolveOtpProviderName')
  const getProvider = otp.getProvider
  assert.equal(typeof getProvider, 'function', 'src/lib/otp.ts must export getProvider')

  // --- Preview ---
  await test('preview + msg91 + number not in allowlist -> mock', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(OTHER), 'mock')
  })
  await test('preview + msg91 + no allowlist set -> mock', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91' }, () => {
    assert.equal(resolve(ALLOWED), 'mock')
  })
  for (const variant of [ALLOWED, '+91 98908 31785', '919890831785', '9890831785', '+91-98908-31785']) {
    await test(`preview + msg91 + allowlisted ${JSON.stringify(variant)} -> msg91`, { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
      assert.equal(resolve(variant), 'msg91')
    })
  }
  await test('preview + allowlist written without "+" still matches', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: '919890831785' }, () => {
    assert.equal(resolve(ALLOWED), 'msg91')
  })
  await test('preview + OTP_PROVIDER unset + allowlisted -> mock', { VERCEL_ENV: 'preview', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(ALLOWED), 'mock')
    assert.equal(resolve(OTHER), 'mock')
  })
  await test('preview + unknown provider "twilio" -> mock', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'twilio', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(ALLOWED), 'mock')
  })
  await test('preview + mock -> mock', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'mock', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(ALLOWED), 'mock')
  })
  await test('preview + msg91 + garbage phone -> mock (no throw)', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve('not a phone'), 'mock')
    assert.equal(resolve(''), 'mock')
  })

  // --- Local / development ---
  await test('VERCEL_ENV undefined (local) + msg91 + not allowlisted -> mock', { OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(OTHER), 'mock')
  })
  await test('VERCEL_ENV undefined (local) + unset -> mock', {}, () => {
    assert.equal(resolve(OTHER), 'mock')
  })
  await test('development + msg91 + not allowlisted -> mock', { VERCEL_ENV: 'development', OTP_PROVIDER: 'msg91' }, () => {
    assert.equal(resolve(OTHER), 'mock')
  })

  // --- Production: fail-safe unchanged ---
  await test('production + unset -> msg91', { VERCEL_ENV: 'production' }, () => {
    assert.equal(resolve(OTHER), 'msg91')
    assert.equal(resolve(), 'msg91')
  })
  await test('production + msg91 -> msg91 (allowlist irrelevant)', { VERCEL_ENV: 'production', OTP_PROVIDER: 'msg91' }, () => {
    assert.equal(resolve(OTHER), 'msg91')
  })
  await test('production + mock -> mock', { VERCEL_ENV: 'production', OTP_PROVIDER: 'mock' }, () => {
    assert.equal(resolve(OTHER), 'mock')
  })

  // --- Route's LOGIN no-user / no-phone call: no phone yet ---
  await test('no-phone call outside prod -> mock, even with msg91', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST }, () => {
    assert.equal(resolve(), 'mock')
  })
  await test('no-phone call locally -> mock', {}, () => {
    assert.equal(resolve(), 'mock')
  })

  // --- Provider send with fetch stubbed ---
  await test('preview + msg91 + not allowlisted: getProvider is mock and send makes zero fetch calls', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST, ...KEYS }, async () => {
    const provider = getProvider(OTHER)
    assert.equal(provider.name, 'mock')
    await provider.send(OTHER, '123456')
    assert.equal(fetchCalls.length, 0)
  })
  await test('preview + unset: getProvider is mock and send makes zero fetch calls', { VERCEL_ENV: 'preview', ...KEYS }, async () => {
    const provider = getProvider(ALLOWED)
    assert.equal(provider.name, 'mock')
    await provider.send(ALLOWED, '123456')
    assert.equal(fetchCalls.length, 0)
  })
  await test('preview + msg91 + allowlisted: exactly one (stubbed) MSG91 call to that number', { VERCEL_ENV: 'preview', OTP_PROVIDER: 'msg91', SMS_TEST_ALLOWLIST: ALLOWLIST, ...KEYS }, async () => {
    const provider = getProvider('+91 98908 31785')
    assert.equal(provider.name, 'msg91')
    await provider.send('+91 98908 31785', '123456')
    assert.equal(fetchCalls.length, 1)
    assert.match(fetchCalls[0].url, /control\.msg91\.com/)
    assert.equal(JSON.parse(fetchCalls[0].body).mobile, '919890831785')
  }, { msg91: true })

  // --- Single source of truth: only the resolver reads OTP_PROVIDER ---
  await test('OTP request route uses the resolver, not its own OTP_PROVIDER check', {}, () => {
    const route = readFileSync(path.join(__dirname, '..', 'src', 'app', 'api', 'auth', 'otp', 'request', 'route.ts'), 'utf8')
    assert.doesNotMatch(route, /OTP_PROVIDER/)
    assert.match(route, /resolveOtpProviderName\(\)/)
  })
  await test('otp.ts reads OTP_PROVIDER exactly once (in the resolver)', {}, () => {
    const src = readFileSync(path.join(__dirname, '..', 'src', 'lib', 'otp.ts'), 'utf8')
    assert.equal(src.match(/process\.env\.OTP_PROVIDER/g)?.length, 1)
  })

  console.log(`\n${passed} passed`)
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err)
    process.exit(1)
  }
)
