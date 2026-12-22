// R1 / GEN-2612-014 (22 Dec 2026) - self-tests for src/lib/token-crypto.ts
// (AES-256-GCM for Razorpay OAuth tokens). Regression shape: on origin/qa
// the module does not exist, so this fails; on the branch it passes.
//
//   npx tsx scripts/token-crypto.test.ts
import assert from 'node:assert/strict'
import { decryptToken, deriveTokenKey, encryptToken } from '../src/lib/token-crypto'
import { isFlagOn } from '../src/lib/feature-flags'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const envA = { NEXTAUTH_SECRET: 'secret-a' }
const envB = { NEXTAUTH_SECRET: 'secret-b' }

test('round trip with the NEXTAUTH_SECRET-derived key', () => {
  const key = deriveTokenKey(envA)
  assert.equal(key.length, 32)
  const enc = encryptToken('rzp_access_abc123', key)
  assert.ok(enc.startsWith('v1.'))
  assert.ok(!enc.includes('rzp_access_abc123'))
  assert.equal(decryptToken(enc, key), 'rzp_access_abc123')
})

test('same plaintext encrypts differently each time (random IV)', () => {
  const key = deriveTokenKey(envA)
  assert.notEqual(encryptToken('x', key), encryptToken('x', key))
})

test('tampered ciphertext throws', () => {
  const key = deriveTokenKey(envA)
  const enc = encryptToken('token-value', key)
  const parts = enc.split('.')
  const ct = Buffer.from(parts[3], 'base64url')
  ct[0] ^= 0x01
  parts[3] = ct.toString('base64url')
  assert.throws(() => decryptToken(parts.join('.'), key))
})

test('tampered tag throws', () => {
  const key = deriveTokenKey(envA)
  const parts = encryptToken('token-value', key).split('.')
  const tag = Buffer.from(parts[2], 'base64url')
  tag[0] ^= 0xff
  parts[2] = tag.toString('base64url')
  assert.throws(() => decryptToken(parts.join('.'), key))
})

test('different key throws', () => {
  const enc = encryptToken('token-value', deriveTokenKey(envA))
  assert.throws(() => decryptToken(enc, deriveTokenKey(envB)))
})

test('malformed payload throws', () => {
  assert.throws(() => decryptToken('not-a-payload', deriveTokenKey(envA)))
  assert.throws(() => decryptToken('v2.a.b.c', deriveTokenKey(envA)))
})

test('RAZORPAY_TOKEN_ENC_KEY wins over NEXTAUTH_SECRET; hex and base64 accepted', () => {
  const hex = 'ab'.repeat(32)
  assert.deepEqual(deriveTokenKey({ RAZORPAY_TOKEN_ENC_KEY: hex, NEXTAUTH_SECRET: 's' }), Buffer.from(hex, 'hex'))
  const raw = Buffer.alloc(32, 7)
  assert.deepEqual(deriveTokenKey({ RAZORPAY_TOKEN_ENC_KEY: raw.toString('base64') }), raw)
  assert.equal(deriveTokenKey({ RAZORPAY_TOKEN_ENC_KEY: 'short passphrase' }).length, 32)
  assert.notDeepEqual(deriveTokenKey({ RAZORPAY_TOKEN_ENC_KEY: hex, NEXTAUTH_SECRET: 's' }), deriveTokenKey({ NEXTAUTH_SECRET: 's' }))
})

test('no key material at all throws (fails closed)', () => {
  assert.throws(() => deriveTokenKey({}))
})

test('RAZORPAY_CONNECT flag is OFF unless exactly "1"', () => {
  assert.equal(isFlagOn('RAZORPAY_CONNECT', {}), false)
  assert.equal(isFlagOn('RAZORPAY_CONNECT', { FLAG_RAZORPAY_CONNECT: 'true' }), false)
  assert.equal(isFlagOn('RAZORPAY_CONNECT', { FLAG_RAZORPAY_CONNECT: '1' }), true)
})

console.log(`\n${passed} passed`)
