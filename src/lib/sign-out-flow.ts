// Batch 4 A1 item 3 (25 Dec, approved by the owner) - an admin lost
// notifications after 30 idle minutes: IdleTimeoutGuard's sign-out went
// through signOutAndClearCache, which deleted this device's push
// registration. Rule now, by kind of sign-out:
//   manual      (Sign out tapped)      -> registration removed (as before)
//   suspended / invalidated            -> registration removed (as before)
//   idle        (IdleTimeoutGuard)     -> registration KEPT: the person is
//               still the owner of this phone, and tapping a notification
//               after the idle sign-out leads through /login?next= to it.
// Another person signing in on the device still takes the registration
// over (relinkPushSubscription, unchanged). Pure, with the side effects
// passed in, so scripts/sign-out-flow.test.ts runs every kind.

import { loginUrlFor } from './session-check'

export type SignOutKind = 'manual' | 'idle' | 'suspended' | 'invalidated'

export function keepsPushRegistration(kind: SignOutKind): boolean {
  return kind === 'idle'
}

export interface SignOutDeps {
  clearOfflineTickets: () => void
  releasePushSubscription: () => Promise<void>
  clearSwRuntimeCache: () => Promise<void>
  clearLocationCookie: () => Promise<unknown>
  signOut: () => Promise<unknown>
  navigate: (url: string) => void
}

export async function performSignOut(deps: SignOutDeps, target: string, kind: SignOutKind = 'manual'): Promise<unknown> {
  deps.clearOfflineTickets()
  await Promise.all([
    keepsPushRegistration(kind) ? Promise.resolve() : deps.releasePushSubscription(),
    deps.clearSwRuntimeCache(),
    deps.clearLocationCookie().catch(() => {
      // Offline: the cookie stays, the sign-out must still happen.
    }),
  ])
  const result = await deps.signOut()
  deps.navigate(target)
  return result
}

/** /login?idle=1, with the page the person was on as `next`. */
export function idleSignOutUrl(current: string): string {
  return loginUrlFor(current, { idle: '1' })
}
