// BUG-2612-034 - the header search was events-only on every page: on
// /venues typing "Delhi" jumped to Events ("No events matching 'Delhi'").
// The header search now follows the page: venues on /venues and venue
// pages, artists on /artists and artist pages, events everywhere else
// (unchanged). Pure so it can be self-tested (scripts/header-search-scope.test.ts).

export type HeaderSearchScope = 'events' | 'venues' | 'artists'

function normalise(pathname: string | null): string {
  if (!pathname || pathname === '/') return '/'
  return pathname.replace(/\/$/, '')
}

/** Which list the header search searches on this route. */
export function headerSearchScope(pathname: string | null): HeaderSearchScope {
  const p = normalise(pathname)
  if (p === '/venues' || p.startsWith('/venues/')) return 'venues'
  if (p === '/artists' || p.startsWith('/artists/')) return 'artists'
  return 'events'
}

/** The list page for a scope. */
export const SCOPE_LIST_ROUTE: Record<HeaderSearchScope, string> = {
  events: '/events',
  venues: '/venues',
  artists: '/artists',
}

/** True when the route IS the scope's list page (search filters in place). */
export function isScopeListRoute(pathname: string | null): boolean {
  return normalise(pathname) === SCOPE_LIST_ROUTE[headerSearchScope(pathname)]
}

/** Where Enter goes from a page that is not the list itself. Events keep ?search= (unchanged). */
export function headerSearchHref(scope: HeaderSearchScope, query: string): string {
  const q = encodeURIComponent(query.trim())
  return scope === 'events' ? `/events?search=${q}` : `${SCOPE_LIST_ROUTE[scope]}?q=${q}`
}
