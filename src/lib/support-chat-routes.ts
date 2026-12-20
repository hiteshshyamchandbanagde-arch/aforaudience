// Where the floating support chat button (.afa-support-chat-btn) is not
// rendered. BUG-2612-027 (20 Dec 2026): it sat over the form on sign-up,
// sign-in and phone verification at 390, so those are out too. The
// welcome sequence is a takeover on any URL, so it hides the button with
// its own marker (globals.css, [data-afa-welcome-sequence]).
// Pure module so scripts/support-chat-routes.test.ts runs without React.
export const SUPPORT_CHAT_EXCLUDED_PREFIXES = [
  '/auth',
  '/checkout',
  '/api',
  '/admin',
  '/dashboard/messages',
  '/register',
  '/login',
  '/verify-phone',
] as const

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`)
}

export function supportChatHiddenOn(pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return SUPPORT_CHAT_EXCLUDED_PREFIXES.some((p) => matchesPrefix(pathname, p))
}
