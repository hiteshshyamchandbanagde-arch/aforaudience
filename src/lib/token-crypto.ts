// R1 / GEN-2612-014 (22 Dec 2026) - AES-256-GCM encryption for third-party
// OAuth tokens at rest (Razorpay access / refresh tokens). Server only.
//
// Key: env RAZORPAY_TOKEN_ENC_KEY when set (32 bytes as base64 or 64 hex
// chars; any other string is stretched with HKDF), else derived via
// HKDF-SHA256 from NEXTAUTH_SECRET with info "razorpay-oauth-token-v1".
// Ciphertext format: "v1.<iv b64url>.<tag b64url>.<ciphertext b64url>".
// Decrypt throws on a tampered payload or a wrong key. Never log tokens.
import crypto from 'crypto'

const INFO = 'razorpay-oauth-token-v1'
const SALT = 'aforaudience-token-crypto'

/** Turns the configured secret material into a 32-byte AES key. */
export function deriveTokenKey(env: Record<string, string | undefined> = process.env): Buffer {
  const explicit = env.RAZORPAY_TOKEN_ENC_KEY?.trim()
  if (explicit) {
    if (/^[0-9a-f]{64}$/i.test(explicit)) return Buffer.from(explicit, 'hex')
    const b64 = Buffer.from(explicit, 'base64')
    if (b64.length === 32 && /^[A-Za-z0-9+/=_-]+$/.test(explicit)) return b64
    return Buffer.from(crypto.hkdfSync('sha256', explicit, SALT, INFO, 32))
  }
  const secret = env.NEXTAUTH_SECRET || env.AUTH_SECRET
  if (!secret) throw new Error('token-crypto: no RAZORPAY_TOKEN_ENC_KEY or NEXTAUTH_SECRET configured')
  return Buffer.from(crypto.hkdfSync('sha256', secret, SALT, INFO, 32))
}

export function encryptToken(plain: string, key: Buffer = deriveTokenKey()): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.')
}

export function decryptToken(payload: string, key: Buffer = deriveTokenKey()): string {
  const parts = payload.split('.')
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('token-crypto: bad payload')
  const [, ivB, tagB, ctB] = parts
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64url')), decipher.final()]).toString('utf8')
}
