// BUG-2612-045 - sign-out in the installed PWA left the Chrome tab signed
// in, and a stale /register rendered with a SIGN OUT header. Pages and
// endpoints whose response depends on who is signed in must never be
// served from any cache: the browser's HTTP cache / bfcache
// (`Cache-Control: no-store`, next.config.ts headers()) and the service
// worker's runtime cache (public/sw.js NO_STORE_PREFIXES, kept in sync by
// scripts/auth-no-store.test.ts).
//
// /tickets is deliberately NOT here: its offline shell is fetched signed
// out (credentials: 'omit') and holds nobody's data (BUG-2610-001).
export const NO_STORE_PREFIXES = [
  '/api/auth',
  '/profile',
  '/register',
  '/login',
  '/dashboard',
  '/settings',
  '/verify-phone',
  '/verify-email',
  '/messages',
] as const

/** True when `pathname` is (under) one of the no-store prefixes. */
export function isNoStorePath(pathname: string): boolean {
  return NO_STORE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/** next.config.ts headers() sources: the bare path and everything under it. */
export function noStoreHeaderSources(): string[] {
  return NO_STORE_PREFIXES.flatMap((p) => [p, `${p}/:path*`])
}

export const NO_STORE_VALUE = 'no-store, max-age=0'
