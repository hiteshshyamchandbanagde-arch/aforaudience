'use client'

// Batch 4 A1 item 2 (25 Dec) - the one shared guard every signed-in page
// calls when useSession says "unauthenticated" (it used to be ~45 copies
// of `router.push('/login')`). The decision itself is in session-check.ts:
// ask /api/auth/session again (3 tries). Then:
//   signed-in  -> the session is back: tell next-auth to re-read it, so the
//                 page AND the header (same SessionProvider) are signed in;
//   invalid    -> same re-read; SessionGuard then signs out (suspended /
//                 invalidated), so there is no loop through /login;
//   signed-out -> /login?next=<this address> (own-site paths only);
//   offline    -> stay on the page; SessionCheckBar shows
//                 "No connection, try again".
// One check at a time for the whole app: a page and its header both
// calling this share the same request.
import { loginUrlFor, recheckSession, type SessionCheck } from './session-check'

type Navigator = { replace: (url: string) => void }
export type GuardState = 'idle' | 'checking' | 'offline'

let state: GuardState = 'idle'
const listeners = new Set<() => void>()
let inflight: Promise<SessionCheck> | null = null
let lastRouter: Navigator | null = null

function setState(next: GuardState) {
  if (state === next) return
  state = next
  listeners.forEach((l) => l())
}

export function subscribeGuardState(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const getGuardState = (): GuardState => state
export const getServerGuardState = (): GuardState => 'idle'

function currentAddress(): string {
  try {
    return window.location.pathname + window.location.search + window.location.hash
  } catch {
    return '/'
  }
}

/**
 * next-auth 4.24 stops re-reading the session once it holds null (its
 * visibilitychange refetch skips a null session), so a session that came
 * back would never reach the header. Its own cross-tab "storage" message
 * makes the SessionProvider fetch again; sent to this tab, it does the
 * same here.
 */
export function resyncSession(): void {
  try {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'nextauth.message',
        newValue: JSON.stringify({ event: 'session', data: { trigger: 'getSession' }, timestamp: Math.floor(Date.now() / 1000) }),
      }),
    )
  } catch {
    // Not in a browser.
  }
}

/**
 * Call instead of `router.push('/login')` when useSession reports
 * "unauthenticated". `onOffline` replaces the bar (My Tickets shows its
 * saved tickets instead).
 */
export function guardSignIn(router: Navigator, opts: { onOffline?: () => void } = {}): Promise<SessionCheck> {
  lastRouter = router
  if (inflight) {
    if (opts.onOffline) inflight.then((r) => r === 'offline' && opts.onOffline?.())
    return inflight
  }
  setState('checking')
  inflight = recheckSession(() => fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin' }))
    .then((result) => {
      if (result === 'signed-in' || result === 'invalid') {
        setState('idle')
        resyncSession()
      } else if (result === 'signed-out') {
        setState('idle')
        router.replace(loginUrlFor(currentAddress()))
      } else if (opts.onOffline) {
        setState('idle')
        opts.onOffline()
      } else {
        setState('offline')
      }
      return result
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** "Try again" on the bar: the same check, for the last page that asked. */
export function retrySignInCheck(): void {
  if (lastRouter) guardSignIn(lastRouter)
}
