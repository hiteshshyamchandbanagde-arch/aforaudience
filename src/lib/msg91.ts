// MSG91 v5 OTP API wants the mobile number with country code and no "+"
// (e.g. 919876543210). India-only for now (DLT template registration).
// Throws on anything that isn't a valid Indian mobile so we never send.
export function toMsg91Mobile(phone: string): string {
  const cleaned = phone.replace(/[\s-]/g, "").replace(/^\+/, "")
  if (/^\d{10}$/.test(cleaned) && !cleaned.startsWith("0")) return `91${cleaned}`
  if (/^0\d{10}$/.test(cleaned)) return `91${cleaned.slice(1)}`
  if (/^91\d{10}$/.test(cleaned)) return cleaned
  throw new Error(
    `MSG91: unsupported mobile number "${phone}" - expected an Indian number (10 digits, 0 + 10 digits, or 91 + 10 digits).`
  )
}
