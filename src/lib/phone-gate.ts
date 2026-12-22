// SMS OTP toggle (Hitesh, 17 Nov) - the one place that decides whether a
// user's unverified phone blocks an action. Pure (no Prisma) so the
// self-test can run it without a database; callers pass in the settings
// read (getPlatformSettings()).
//
// smsOtpEnabled ON  = today's behaviour: an unverified phone is gated.
// smsOtpEnabled OFF = no SMS can be sent, so the phone gate is waived for
//                     everyone. `isVerified` keeps meaning "phone verified"
//                     and is never set true without an OTP.
//
// Every server gate (src/app/api/**) goes through needsPhoneVerification -
// scripts/phone-gate.test.ts guards that no route reads user.isVerified or
// the old requireVerifiedPhone directly.

export type PhoneGateSettings = { smsOtpEnabled: boolean }

/** Is phone verification a thing at all right now? */
export function phoneVerificationRequired(settings: PhoneGateSettings): boolean {
  return settings.smsOtpEnabled === true
}

/** Must this user verify their phone before a gated action? */
export function needsPhoneVerification(
  user: { isVerified: boolean },
  settings: PhoneGateSettings
): boolean {
  return phoneVerificationRequired(settings) && !user.isVerified
}

/**
 * The refusal every SMS OTP endpoint returns while smsOtpEnabled is off
 * (404: the feature isn't there). null = go ahead.
 */
export function smsOtpBlock(settings: PhoneGateSettings) {
  if (phoneVerificationRequired(settings)) return null
  return {
    status: 404,
    body: { error: "SMS OTP is not available.", code: "SMS_OTP_DISABLED" },
  } as const
}

/**
 * BUG-2612-018 - the 403 body every requirePhoneVerification gate returns.
 * `code` lets the client offer "Verify now" (-> /verify-phone?next=...)
 * instead of a dead-end toast; `error` stays the human-readable reason.
 */
export function phoneNotVerifiedBody(action: string) {
  return {
    error: `Please verify your mobile number before ${action}.`,
    code: 'PHONE_NOT_VERIFIED',
  } as const
}

/**
 * BUG-2612-018 - client side of phoneNotVerifiedBody: the "Verify now"
 * toast action for a gate refusal, or undefined for any other error.
 * `currentPath` is where the user should land after verifying.
 */
export function verifyNowAction(
  data: unknown,
  actionLabel: string,
  currentPath: string
): { actionLabel: string; href: string } | undefined {
  if ((data as { code?: unknown } | null)?.code !== 'PHONE_NOT_VERIFIED') return undefined
  return { actionLabel, href: `/verify-phone?next=${encodeURIComponent(currentPath)}` }
}

/**
 * For callers that `throw new Error(data.error || fallback)` and toast in
 * the catch: same Error, carrying `toastAction` when it is a gate refusal,
 * so the catch can `showToast(err.message, 'error', err.toastAction)`.
 */
export function errorWithVerifyAction(
  message: string,
  data: unknown,
  actionLabel: string,
  currentPath: string
): Error & { toastAction?: { actionLabel: string; href: string } } {
  return Object.assign(new Error(message), { toastAction: verifyNowAction(data, actionLabel, currentPath) })
}

/** Where to come back to after /verify-phone (client only). */
export function currentPathForVerify(): string {
  if (typeof window === 'undefined') return '/'
  return window.location.pathname + window.location.search
}

/**
 * BUG-2612-018 part B (Hitesh, 20 Dec: "partners - venue owner, organiser,
 * artist - MUST have a phone"; 22 Dec: "the number must be verified -
 * always"). May this user submit a NEW partner application? Used by all
 * three /api/{venue-owners,organisers,artists}/apply routes and by the
 * apply UI on /profile.
 * - A phone saved AND verified by SMS code is required, whatever the SMS
 *   OTP setting. There is no unverified fallback.
 * - Not verified while SMS OTP is OFF -> SMS_UNAVAILABLE (no code can be
 *   sent, so the UI shows "temporarily unavailable" instead of a dead end).
 * Existing partners are not affected (only new applications call this).
 */
export type PartnerPhoneReason = 'NO_PHONE' | 'NOT_VERIFIED' | 'SMS_UNAVAILABLE'
export function partnerPhoneRequirement(
  user: { phone?: string | null; isVerified: boolean },
  settings: PhoneGateSettings
): { ok: true } | { ok: false; reason: PartnerPhoneReason } {
  const hasPhone = typeof user.phone === 'string' && user.phone.trim() !== ''
  if (hasPhone && user.isVerified === true) return { ok: true }
  if (!phoneVerificationRequired(settings)) return { ok: false, reason: 'SMS_UNAVAILABLE' }
  return { ok: false, reason: hasPhone ? 'NOT_VERIFIED' : 'NO_PHONE' }
}

/** The 403 body an apply route returns when the user has no verified phone. */
export const PHONE_REQUIRED_BODY = {
  code: 'PHONE_REQUIRED',
  error: 'Venue owners, organisers and artists need a verified mobile number so audiences and partners can reach you.',
} as const

/** The 403 body while SMS OTP is off and the user has no verified phone. */
export const PHONE_VERIFICATION_UNAVAILABLE_BODY = {
  code: 'PHONE_VERIFICATION_UNAVAILABLE',
  error: 'Phone verification is temporarily unavailable. Please try again later or contact us.',
} as const

/** Which 403 body goes with a failed partnerPhoneRequirement. */
export function partnerPhoneRefusalBody(reason: PartnerPhoneReason) {
  return reason === 'SMS_UNAVAILABLE' ? PHONE_VERIFICATION_UNAVAILABLE_BODY : PHONE_REQUIRED_BODY
}

/**
 * Admin approval screens: the applicant's number only when it is verified
 * (null otherwise), so an admin never acts on an unverified number.
 */
export function verifiedPhoneOrNull(user: { phone?: string | null; isVerified?: boolean | null }): string | null {
  return user.isVerified === true && typeof user.phone === 'string' && user.phone.trim() !== '' ? user.phone : null
}
