// S2 (22 Dec) - Razorpay Checkout prefill builder, shared by ticket checkout
// (R2 OAuth path) and venue "Pay online" (R3).
//
// - email: always passed when we have one.
// - contact: only the user's VERIFIED phone (User.isVerified = phone verified),
//   as digits without "+" (Razorpay expects E.164 minus the plus, e.g.
//   "919876543210"). An unverified phone is never sent.
// - name: passed when present.

export type PrefillUser = {
  name?: string | null
  email?: string | null
  phone?: string | null
  isVerified?: boolean | null
}

export type RazorpayPrefill = { name?: string; email?: string; contact?: string }

/** "+91 98765-43210" -> "919876543210"; bare 10-digit Indian mobile -> "91..."; junk -> undefined. */
export function razorpayContact(phone: string | null | undefined): string | undefined {
  if (!phone) return undefined
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) digits = `91${digits}`
  if (digits.length < 8 || digits.length > 15) return undefined
  return digits
}

export function buildRazorpayPrefill(user: PrefillUser | null | undefined): RazorpayPrefill {
  const out: RazorpayPrefill = {}
  if (!user) return out
  const name = user.name?.trim()
  if (name) out.name = name
  const email = user.email?.trim()
  if (email) out.email = email
  if (user.isVerified === true) {
    const contact = razorpayContact(user.phone)
    if (contact) out.contact = contact
  }
  return out
}

/** next-auth session.user -> PrefillUser (display name over the login username). */
export function prefillUserFromSession(user: unknown): PrefillUser | null {
  if (!user || typeof user !== 'object') return null
  const u = user as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  return {
    name: str(u.displayName) ?? str(u.name),
    email: str(u.email),
    phone: str(u.phone),
    isVerified: u.isVerified === true,
  }
}
