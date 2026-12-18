// GEN-2612-004 - the welcome sequence's final call to action. A person who
// signed up from a role link (`/register?role=venue`) already has
// intendedRole set and goes straight to that role's application. Someone
// who signed up from plain /register picks one on the last welcome screen
// ("What brings you here?"); `chosen` is that pick. Audience, no pick, or
// anything unknown falls back to browsing events, exactly as before.

export type PartnerRole = 'artist' | 'organiser' | 'venue'
export type WelcomeChoice = PartnerRole | 'audience'

export const PARTNER_ROLES: readonly PartnerRole[] = ['artist', 'organiser', 'venue']

export function isPartnerRole(value: unknown): value is PartnerRole {
  return typeof value === 'string' && (PARTNER_ROLES as readonly string[]).indexOf(value) !== -1
}

export type WelcomeFinalCta =
  | { href: string; kind: 'role'; role: PartnerRole }
  | { href: '/events'; kind: 'browse' }

export function welcomeFinalCta(intendedRole: string | null | undefined, chosen: string | null | undefined): WelcomeFinalCta {
  const role = isPartnerRole(intendedRole) ? intendedRole : isPartnerRole(chosen) ? chosen : null
  if (role) return { href: `/profile?role=${role}`, kind: 'role', role }
  return { href: '/events', kind: 'browse' }
}

/** Whether the "What brings you here?" choice is shown: only when no role came from the sign-up link. */
export function shouldAskWelcomeRole(intendedRole: string | null | undefined): boolean {
  return !isPartnerRole(intendedRole)
}
