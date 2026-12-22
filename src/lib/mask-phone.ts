// BUG-2612-041 - the number shown on /verify-phone once it is verified:
// country code kept, the middle hidden, the last five digits shown, e.g.
// "+919876511811" -> "+91 ••••• 11811". Anything that is not a +91 mobile
// keeps only its last four digits.
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '')
  const in10 = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 10 ? digits : null
  if (in10) return `+91 ••••• ${in10.slice(-5)}`
  if (digits.length <= 4) return digits
  return `••••• ${digits.slice(-4)}`
}
