// BUG-2612-019 part B: the UPI reference (UTR) is the payer's only proof the
// payee can check in their bank app. UTRs are 12 digits; anything else is
// flagged softly (still submittable: cash payers leave it empty).
export type UtrHint = 'ok' | 'empty' | 'unusual'

export function normalizeUtr(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, '')
}

export function utrHint(value: string | null | undefined): UtrHint {
  const v = normalizeUtr(value)
  if (!v) return 'empty'
  return /^\d{12}$/.test(v) ? 'ok' : 'unusual'
}
