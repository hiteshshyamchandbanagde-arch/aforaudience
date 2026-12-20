// BUG-2612-018 part A (20 Dec) - a signed-in user with no phone (e.g. a
// Google sign-up) adds one, or changes theirs, by OTP to the NEW number.
// Pure (no Prisma) so scripts/add-phone.test.ts runs without a database;
// /api/users/me/phone/{request,verify} feed it the DB reads.

/** Max PHONE_ADD code requests per user (counted per number) in 24 h. */
export const ADD_PHONE_MAX_REQUESTS_PER_DAY = 5
export const ADD_PHONE_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * Same rule as sign-up (RegisterForm: 10 digits, stored as "+91" + digits).
 * Also accepts what people paste: spaces/dashes, a leading 0, +91 or 91.
 * Returns "+91XXXXXXXXXX", or null if it isn't a 10-digit Indian number.
 */
export function normaliseIndianMobile(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let d = input.replace(/[\s\-().]/g, '')
  if (d.startsWith('+91')) d = d.slice(3)
  else if (d.startsWith('+')) return null
  else if (/^91\d{10}$/.test(d)) d = d.slice(2)
  else if (/^0\d{10}$/.test(d)) d = d.slice(1)
  if (!/^\d{10}$/.test(d)) return null
  return `+91${d}`
}

export type AddPhoneDecision = 'ok' | 'INVALID_PHONE' | 'PHONE_IN_USE' | 'SMS_OFF' | 'TOO_MANY'

/**
 * Should a PHONE_ADD code go out?
 * - existingOwnerId: id of the user who already has this number (null = nobody).
 *   The caller's own number is fine (re-verifying it).
 * - recentRequests: PHONE_ADD codes already sent for this number in the last 24 h.
 */
export function addPhoneDecision(input: {
  sessionUserId: string
  phone: string | null
  existingOwnerId: string | null
  smsOn: boolean
  recentRequests: number
}): AddPhoneDecision {
  if (!input.smsOn) return 'SMS_OFF'
  if (!input.phone) return 'INVALID_PHONE'
  if (input.existingOwnerId && input.existingOwnerId !== input.sessionUserId) return 'PHONE_IN_USE'
  if (input.recentRequests >= ADD_PHONE_MAX_REQUESTS_PER_DAY) return 'TOO_MANY'
  return 'ok'
}

/** The response every refusal maps to (one place so both routes agree). */
export const PHONE_IN_USE_BODY = {
  code: 'PHONE_IN_USE',
  error: 'This number is linked to another account. Sign in with it instead.',
} as const

export type SavePhoneNoOtpDecision = 'ok' | 'INVALID_PHONE' | 'PHONE_IN_USE' | 'SMS_ON'

/**
 * BUG-2612-018 part B - POST /api/users/me/phone { phone }: while SMS OTP
 * is OFF (prod today) a number can be saved WITHOUT a code; it stays
 * unverified (isVerified is never set here). While SMS OTP is ON this path
 * does not exist (SMS_ON -> 404): the OTP path is the only way.
 */
export function savePhoneWithoutOtpDecision(input: {
  sessionUserId: string
  phone: string | null
  existingOwnerId: string | null
  smsOn: boolean
}): SavePhoneNoOtpDecision {
  if (input.smsOn) return 'SMS_ON'
  if (!input.phone) return 'INVALID_PHONE'
  if (input.existingOwnerId && input.existingOwnerId !== input.sessionUserId) return 'PHONE_IN_USE'
  return 'ok'
}

/**
 * BUG-2612-018 B - Profile Mobile row: "+919876543690" -> "+91 98xxx xx690"
 * (first 2 and last 3 digits shown). Anything that isn't a +91 10-digit
 * number is returned as-is (older rows), null/empty -> null.
 */
export function maskIndianMobile(phone: string | null | undefined): string | null {
  if (!phone || !phone.trim()) return null
  const n = normaliseIndianMobile(phone)
  if (!n) return phone
  const d = n.slice(3)
  return `+91 ${d.slice(0, 2)}xxx xx${d.slice(7)}`
}
