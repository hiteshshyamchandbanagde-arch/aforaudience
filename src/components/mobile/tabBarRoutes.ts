// Which bottom bar a route gets on mobile. One source for both
// MobileTabBar (which renders the bar) and DashboardShell (which keeps
// its own older bar out of the way wherever this one shows).
//
// BUG-2609-084 - these used to be two hand-kept lists (an exact-match
// switch in MobileTabBar and MOBILE_TAB_BAR_ROUTES in DashboardShell).
// A route in neither, like /dashboard/organiser/events/<id>, got
// DashboardShell's older bar (Dashboard / My Tickets / Messages /
// Profile / More) in the middle of the organiser dashboard.

export type PrimaryTab = 'messages' | 'tickets' | 'saved' | 'profile'
export type DiscoverSub = 'events' | 'artists' | 'venues' | 'wall-of-fame'
export type RoleBarKind = 'ARTIST' | 'ORGANISER' | 'VENUE_OWNER' | 'ADMIN'

export type BarState =
  | { kind: 'primary'; active: PrimaryTab | null }
  | { kind: 'discover'; active: DiscoverSub }
  | { kind: 'role'; role: RoleBarKind; active: string | null }
  | { kind: 'hidden' }

// Route (+ role, for the one shared route) -> bar state. Exact routes
// first; then the prefix rules for the pages reached from a role bar's
// own lists (an organiser's event or tour, a venue), which keep that
// role's bar with the list they came from highlighted. Everything else -
// public detail pages like /events/[id], checkout, a message thread -
// falls through to 'hidden', as before.
export function deriveBarState(pathname: string | null, role: string | undefined): BarState {
  const p = pathname && pathname !== '/' ? pathname.replace(/\/$/, '') : pathname
  const exact = exactBarState(p, role)
  if (exact) return exact

  if (p) {
    // An organiser's event (detail, edit, lineup, check-in, sales) is
    // reached from My Events; a tour (detail, create) from Tours; a
    // venue (detail, edit, seat map, sales) from My Venues.
    if (p.startsWith('/dashboard/organiser/events/')) return { kind: 'role', role: 'ORGANISER', active: 'my-events' }
    if (p.startsWith('/dashboard/organiser/tours/')) return { kind: 'role', role: 'ORGANISER', active: 'tours' }
    if (p.startsWith('/dashboard/venue/')) return { kind: 'role', role: 'VENUE_OWNER', active: 'my-venues' }
  }

  return { kind: 'hidden' }
}

/**
 * Batch 3 item 7 - a tab-bar root page. The iOS installed-app back arrow
 * never shows on these.
 *
 * 25 Dec 2026 (admin Review / way back on iPhone, item 2): a root is only a
 * page with its OWN visible item in the bottom bar, plus Home ('/'). Pages
 * listed under a role bar's "More" sheet (admin Feedback, Diary...,
 * organiser Payouts/Tours/Edit profile, venue owner Register venue/Account
 * settings) and exact routes with no item at all (/dashboard/audience,
 * admin design-system) are NOT roots: they used to hide the arrow, which
 * left them with no way back in the installed iPhone app.
 */
export function isTabRootPage(pathname: string | null, role: string | undefined): boolean {
  const p = pathname && pathname !== '/' ? pathname.replace(/\/$/, '') : pathname
  const state = exactBarState(p, role)
  if (!state) return false
  if (p === '/') return true
  if (state.kind === 'role') return state.active !== null && ROLE_BAR_TABS[state.role].includes(state.active)
  if (state.kind === 'primary') return state.active !== null && primaryTabsFor(role).includes(state.active)
  return true
}

function exactBarState(p: string | null, role: string | undefined): BarState | null {
  switch (p) {
    case '/':
      return { kind: 'primary', active: null }
    case '/dashboard/messages':
      return { kind: 'primary', active: 'messages' }
    case '/tickets':
      return { kind: 'primary', active: 'tickets' }
    case '/saved':
      return { kind: 'primary', active: 'saved' }
    case '/profile':
      return { kind: 'primary', active: 'profile' }
    // The audience dashboard is a DashboardShell page with no bar item
    // of its own - primary bar, nothing highlighted, same as '/'.
    case '/dashboard/audience':
      return { kind: 'primary', active: null }
    case '/events':
      return { kind: 'discover', active: 'events' }
    case '/artists':
      return { kind: 'discover', active: 'artists' }
    case '/venues':
      return { kind: 'discover', active: 'venues' }
    case '/wall-of-fame':
      return { kind: 'discover', active: 'wall-of-fame' }

    // Artist - run E (Hitesh 13-14 Oct): the overview used to have no bar
    // item (active null), so once you left it the bar had no way back.
    // It is now the bar's first item, "Overview", like Admin's. The gig
    // browser (/dashboard/artist/events) was labelled "My Events" and is
    // now "Find gigs".
    case '/dashboard/artist':
      return { kind: 'role', role: 'ARTIST', active: 'overview' }
    case '/dashboard/artist/events':
      return { kind: 'role', role: 'ARTIST', active: 'find-gigs' }
    case '/dashboard/artist/edit':
      return { kind: 'role', role: 'ARTIST', active: 'edit-profile' }
    case '/dashboard/artist/corporate-inquiries':
      return { kind: 'role', role: 'ARTIST', active: 'inquiries' }

    case '/dashboard/organiser':
      return { kind: 'role', role: 'ORGANISER', active: 'my-events' }
    case '/dashboard/organiser/events/create':
      return { kind: 'role', role: 'ORGANISER', active: 'create' }
    case '/dashboard/organiser/sales':
      return { kind: 'role', role: 'ORGANISER', active: 'sales' }
    case '/dashboard/organiser/payouts':
      return { kind: 'role', role: 'ORGANISER', active: 'payouts' }
    case '/dashboard/organiser/tours':
      return { kind: 'role', role: 'ORGANISER', active: 'tours' }
    case '/dashboard/organiser/edit':
      return { kind: 'role', role: 'ORGANISER', active: 'edit-profile' }

    case '/dashboard/venue':
      return { kind: 'role', role: 'VENUE_OWNER', active: 'my-venues' }
    case '/dashboard/venue/bookings':
      return { kind: 'role', role: 'VENUE_OWNER', active: 'bookings' }
    case '/dashboard/venue/sales':
      return { kind: 'role', role: 'VENUE_OWNER', active: 'sales' }
    case '/dashboard/venue/create':
      return { kind: 'role', role: 'VENUE_OWNER', active: 'register-venue' }
    case '/dashboard/venue/edit':
      return { kind: 'role', role: 'VENUE_OWNER', active: 'account-settings' }

    // Shared route - the page itself resolves `callerSide` from
    // session.user.role (src/app/dashboard/venue-requests/page.tsx),
    // reused here rather than building new role-detection. A signed-in
    // user with neither role hitting this URL directly (shouldn't
    // happen - the page's own gating gives them an empty view, not a
    // redirect) gets the primary bar rather than a guessed-wrong role.
    case '/dashboard/venue-requests':
      if (role === 'ORGANISER') return { kind: 'role', role: 'ORGANISER', active: 'requests' }
      if (role === 'VENUE_OWNER') return { kind: 'role', role: 'VENUE_OWNER', active: 'requests' }
      return { kind: 'primary', active: null }

    // Admin - unlike the other 3 roles' base route, "Overview" is a real
    // bar item pointing at this exact URL (not just an unhighlighted
    // landing state), so it gets its own active id instead of null.
    case '/dashboard/admin':
      return { kind: 'role', role: 'ADMIN', active: 'overview' }
    case '/dashboard/admin/bookings':
      return { kind: 'role', role: 'ADMIN', active: 'bookings' }
    case '/dashboard/admin/revenue':
      return { kind: 'role', role: 'ADMIN', active: 'revenue' }
    case '/dashboard/admin/users':
      return { kind: 'role', role: 'ADMIN', active: 'users' }
    case '/dashboard/admin/artists':
      return { kind: 'role', role: 'ADMIN', active: 'artists' }
    case '/dashboard/admin/diary':
      return { kind: 'role', role: 'ADMIN', active: 'diary' }
    case '/dashboard/admin/feedback':
      return { kind: 'role', role: 'ADMIN', active: 'feedback' }
    case '/dashboard/admin/settings':
      return { kind: 'role', role: 'ADMIN', active: 'settings' }
    // No bar item points here (it is in the desktop sidebar only), so
    // the admin bar shows with nothing highlighted.
    case '/dashboard/admin/design-system':
      return { kind: 'role', role: 'ADMIN', active: null }
  }
  return null
}

/** True when MobileTabBar shows a bar on this route, so no other bottom bar should. */
export function unifiedTabBarShows(pathname: string | null, role: string | undefined): boolean {
  return deriveBarState(pathname, role).kind !== 'hidden'
}

// BUG-2612-033 (Hitesh 21 Dec, max 5 tabs) - partners (organiser, venue
// owner, artist, admin) lost their way back to the dashboard on the
// primary-bar pages (/, /profile, /tickets, messages...): that bar had
// Saved where they need Dashboard. Partners get Dashboard in Saved's slot
// and reach Saved from a link inside Profile. Audience keeps Saved. The
// Discover bar (... Dashboard) and the role work bars are unchanged.
export const PARTNER_ROLES: readonly string[] = ['ORGANISER', 'VENUE_OWNER', 'ARTIST', 'ADMIN']

export function isPartnerRole(role: string | undefined): boolean {
  return !!role && PARTNER_ROLES.includes(role)
}

/** Primary-bar tab ids for a role, in bar order. */
export type PrimaryBarTab = 'discover' | 'dashboard' | PrimaryTab

export function primaryTabsFor(role: string | undefined): PrimaryBarTab[] {
  return isPartnerRole(role)
    ? ['discover', 'messages', 'tickets', 'dashboard', 'profile']
    : ['discover', 'messages', 'tickets', 'saved', 'profile']
}

/**
 * Tab ids of the bottom bar a role sees on a page ([] = no bar). Only the
 * primary bar varies by role; the Discover bar and the role work bars are
 * owned by MobileTabBar's item lists and listed here for the inventory.
 */
export function tabsFor(role: string | undefined, pathname: string | null): string[] {
  const state = deriveBarState(pathname, role)
  switch (state.kind) {
    case 'primary':
      return [...primaryTabsFor(role)]
    case 'discover':
      return ['events', 'artists', 'venues', 'wall-of-fame', 'dashboard']
    case 'role':
      return ROLE_BAR_TABS[state.role]
    default:
      return []
  }
}

export const ROLE_BAR_TABS: Record<RoleBarKind, string[]> = {
  ARTIST: ['overview', 'find-gigs', 'edit-profile', 'inquiries'],
  ORGANISER: ['my-events', 'create', 'sales', 'requests', 'more'],
  VENUE_OWNER: ['my-venues', 'bookings', 'sales', 'requests', 'more'],
  ADMIN: ['overview', 'bookings', 'revenue', 'users', 'more'],
}

/**
 * The items of each role bar's "More" sheet, in sheet order. Must match
 * MobileTabBar's *MoreItems lists (scripts/ios-back.test.ts checks it).
 * These pages are not roots (isTabRootPage), so they get the iOS arrow.
 */
export const ROLE_BAR_MORE_TABS: Record<RoleBarKind, string[]> = {
  ARTIST: [],
  ORGANISER: ['payouts', 'tours', 'edit-profile'],
  VENUE_OWNER: ['register-venue', 'account-settings'],
  ADMIN: ['artists', 'diary', 'feedback', 'settings'],
}

/**
 * BUG-2612-033 FIX-1 - Profile's quick-link rows for a role, in order.
 * `desktop: true` rows also show at lg+ (1440). Partners reach Saved only
 * from here (their phone bar has Dashboard in its slot, and there is no
 * desktop Saved link anywhere else), so their Saved row shows at every
 * width. Audience keeps Saved in the bar and gets no Saved row; its
 * Dashboard/Messages rows stay phone-only (the desktop sidebar has them).
 */
export type ProfileQuickLinkId = 'dashboard' | 'messages' | 'saved' | 'help' | 'refund-policy'
/**
 * Batch 4 A2 item 7 - the refund policy could not be found on a phone (the
 * only general link is the small print at the foot of the home page). Every
 * role gets a "Refund & Cancellation" row last, phone size only (the
 * desktop footer has it).
 */
const REFUND_POLICY_ROW = { id: 'refund-policy' as const, desktop: false }
export function profileQuickLinksFor(role: string | undefined, faqOn = false): { id: ProfileQuickLinkId; desktop: boolean }[] {
  // BUG-2612-059 (Hitesh 22 Dec) - partners' Dashboard and Messages are in
  // their phone bar (BUG-2612-033) and the desktop sidebar, so their quick
  // links are Saved only, plus Help & FAQ while FLAG_FAQ is on.
  if (isPartnerRole(role)) {
    const rows: { id: ProfileQuickLinkId; desktop: boolean }[] = [{ id: 'saved', desktop: true }]
    if (faqOn) rows.push({ id: 'help', desktop: true })
    rows.push(REFUND_POLICY_ROW)
    return rows
  }
  return [
    { id: 'dashboard', desktop: false },
    { id: 'messages', desktop: false },
    REFUND_POLICY_ROW,
  ]
}
