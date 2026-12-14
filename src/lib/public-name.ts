// BUG-2612-006 - the name another user sees for someone. Signup promises the
// username (User.name, e.g. "poo_curtaincall") is "not shown publicly", so
// anything shown to a DIFFERENT user goes stage name → display name, and the
// username only as a last resort for accounts that never set a display name.
export type PublicNameInput = {
  stageName?: string | null
  displayName?: string | null
  name?: string | null
}

const clean = (s: string | null | undefined) => (typeof s === 'string' ? s.trim() : '')

export function publicName(p: PublicNameInput | null | undefined, fallback = ''): string {
  if (!p) return fallback
  return clean(p.stageName) || clean(p.displayName) || clean(p.name) || fallback
}
