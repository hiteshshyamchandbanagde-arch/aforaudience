// Batch 3 item 7 (24 Dec) - iOS has no system back button, so the
// installed app (Home Screen) had no way back on pages without a BackLink.
// Pure helpers (no React) so scripts/ios-back.test.ts runs in plain tsx.
import { isTabRootPage } from '@/components/mobile/tabBarRoutes'

/** iPhone / iPad (iPadOS reports a Mac UA with touch points). */
export function isIosDevice(ua: string, platform: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  return platform === 'MacIntel' && maxTouchPoints > 1
}

/** The arrow shows only in the installed iOS app, and never on a tab-bar root page. */
export function showIosBack(opts: { standalone: boolean; ios: boolean; pathname: string | null; role?: string; backLinkOnPage: boolean }): boolean {
  if (!opts.standalone || !opts.ios) return false
  if (opts.backLinkOnPage) return false
  return !isTabRootPage(opts.pathname, opts.role)
}

/**
 * Where the arrow goes when there is no in-app page before this one (the
 * app was opened straight on it, e.g. from a notification): the section's
 * root. Never leaves the app.
 */
export function sectionRoot(pathname: string | null): string {
  const p = (pathname || '/').replace(/\/$/, '') || '/'
  const roots = [
    '/dashboard/organiser',
    '/dashboard/venue',
    '/dashboard/artist',
    '/dashboard/admin',
    '/dashboard/messages',
    '/dashboard/audience',
    '/events',
    '/artists',
    '/venues',
    '/wall-of-fame',
    '/tickets',
    '/saved',
    '/profile',
  ]
  for (const r of roots) if (p === r || p.startsWith(r + '/')) return r
  if (p.startsWith('/dashboard/venue-requests')) return '/dashboard/venue-requests'
  return '/'
}

/**
 * The in-app trail of visited paths (kept in sessionStorage). Arriving on
 * the path just before the current one is a back step (pop); the same path
 * again (reload) changes nothing; anything else is a forward step (push).
 */
export function nextNavStack(stack: string[], path: string): string[] {
  const top = stack[stack.length - 1]
  if (top === path) return stack
  if (stack.length >= 2 && stack[stack.length - 2] === path) return stack.slice(0, -1)
  const next = [...stack, path]
  return next.length > 50 ? next.slice(-50) : next
}

/** True when there is an in-app page before the current one. */
export function hasInAppPrevious(stack: string[]): boolean {
  return stack.length >= 2
}

/**
 * iOS's own back gesture starts at the screen's left edge. Swipe handlers
 * (artist profile, My Feedback, admin feedback panel) ignore touches that
 * start within this many px of it, so the system swipe keeps working.
 */
export const IOS_EDGE_SWIPE_PX = 24
export function startsAtLeftEdge(clientX: number): boolean {
  return clientX < IOS_EDGE_SWIPE_PX
}
