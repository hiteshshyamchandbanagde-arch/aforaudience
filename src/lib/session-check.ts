// Batch 4 A1 item 2 (25 Dec) - "tapping a notification shows the sign-in
// page although the person is signed in". next-auth 4.24 re-reads the
// session whenever the app comes back to the screen; when that one request
// fails (phone just unlocked, network not ready) it gets null, useSession
// says "unauthenticated" and every signed-in page used to push to /login.
// This module decides, without React, what an "unauthenticated" really
// means: ask /api/auth/session again a few times and only a clear answer
// "no session" counts as signed out. Pure, so scripts/session-check.test.ts
// runs it with a fake fetch.

export type SessionCheck =
  | 'signed-in' // the session is there: the earlier failure was the network
  | 'signed-out' // the server clearly said "no session"
  | 'invalid' // signed in, but suspended / invalidated: SessionGuard signs out
  | 'offline' // no clear answer after every try

/** What one /api/auth/session answer means, or null when it is no answer at all. */
export function readSessionAnswer(ok: boolean, body: unknown): Exclude<SessionCheck, 'offline'> | null {
  if (!ok || body === null || typeof body !== 'object') return null
  const b = body as { user?: unknown; error?: unknown }
  if (b.error === 'SessionInvalidated' || b.error === 'AccountSuspended') return 'invalid'
  if (b.user && typeof b.user === 'object') return 'signed-in'
  // next-auth answers {} (200) when there is no session.
  if (Object.keys(b).length === 0) return 'signed-out'
  return null
}

export type SessionFetch = () => Promise<{ ok: boolean; json: () => Promise<unknown> }>

export const RECHECK_WAITS_MS = [500, 1500] as const

/**
 * Asks the session endpoint up to `waits.length + 1` times (3 by default),
 * waiting between tries. A thrown fetch, a non-2xx or an unreadable body
 * is "no answer" and is tried again.
 */
export async function recheckSession(
  fetchSession: SessionFetch,
  opts: { waits?: readonly number[]; sleep?: (ms: number) => Promise<void> } = {},
): Promise<SessionCheck> {
  const waits = opts.waits ?? RECHECK_WAITS_MS
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  for (let i = 0; i <= waits.length; i++) {
    if (i > 0) await sleep(waits[i - 1])
    try {
      const res = await fetchSession()
      let body: unknown = null
      try {
        body = await res.json()
      } catch {
        body = null
      }
      const answer = readSessionAnswer(res.ok, body)
      if (answer) return answer
    } catch {
      // No response at all: try again.
    }
  }
  return 'offline'
}

/**
 * An own-site path to go on to after sign-in, or null. Only "/x..." paths:
 * no "//host", no "/\host", no scheme, no control characters, and never
 * back to /login itself (that would loop).
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  if (!/^\/(?![/\\])/.test(raw)) return null
  if (/[\u0000-\u001f\\]/.test(raw)) return null
  const path = raw.split(/[?#]/)[0].replace(/\/+$/, '')
  if (path === '/login') return null
  return raw
}

/** /login with the current address as `next` (when it is an own-site path). */
export function loginUrlFor(current: string | null | undefined, extra?: Record<string, string>): string {
  const params = new URLSearchParams(extra)
  const next = safeNext(current)
  if (next && next !== '/') params.set('next', next)
  const q = params.toString()
  return q ? `/login?${q}` : '/login'
}

/** Where /login sends someone after sign-in, or while already signed in. */
export function postLoginTarget(params: { get(name: string): string | null }): string {
  const next = safeNext(params.get('next')) ?? safeNext(params.get('callbackUrl'))
  if (next) return next
  const role = params.get('role')
  return role ? `/profile?role=${encodeURIComponent(role)}` : '/'
}
