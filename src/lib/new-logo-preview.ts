// New-logo switch (Hitesh, 6 Dec 2026; DEFAULT ON since 13 Dec 2026).
//
// The arch-A logo (gold arch, terracotta curtains, three birds) is the
// default for everyone. The old Spotlight & Crowd header/intro/loader stay
// reachable as an emergency fallback only:
//
//   ?newlogo=0 on any URL  -> sets cookie afa_newlogo=0 (path /, 30 days): old logo
//   ?newlogo=1             -> clears that cookie: back to the default (new logo)
//
// The fallback switches the header, intro and loader only: the browser/PWA
// icon files are the new art for everyone (the old icon art is no longer
// shipped as files).
//
// Everything here is pure (strings in, values out) so it can be unit
// tested without a browser: scripts/new-logo-preview.test.ts.

export const NEW_LOGO_COOKIE = 'afa_newlogo'
export const NEW_LOGO_PARAM = 'newlogo'
export const NEW_LOGO_MAX_AGE_S = 30 * 24 * 60 * 60

// Session key for "the intro already played in this browser session".
export const LOGO_INTRO_SESSION_KEY = 'afa_logo_intro_seen'

// v2 asset paths (public/brand/v2/).
export const NEW_LOGO_ASSETS = {
  mark96: '/brand/v2/mark-96.png',
  mark512: '/brand/v2/mark-512.png',
  gold: '/brand/v2/gold.webp',
  curtain: '/brand/v2/curtain.webp',
  base: '/brand/v2/base.webp',
  birds: ['/brand/v2/bird1.webp', '/brand/v2/bird2.webp', '/brand/v2/bird3.webp'] as const,
  favicon16: '/brand/v2/favicon-16.png',
  favicon32: '/brand/v2/favicon-32.png',
  appleTouch: '/brand/v2/apple-touch-180.png',
  // Intro backdrops (Gemini reference clean plates, watermark-free, 12 Dec):
  // the lit theatre, then the dark stage with the lamp + narrow beam.
  theatreLit: '/brand/v2/intro-theatre-lit.webp',
  stageDark: '/brand/v2/intro-stage-dark.webp',
} as const

function searchOf(search: string): URLSearchParams {
  const s = search.includes('?') ? search.slice(search.indexOf('?')) : search
  return new URLSearchParams(s)
}

/**
 * What the URL asks for: 'on' (?newlogo=1), 'off' (?newlogo=0), or null
 * (no instruction, keep whatever the cookie says). Accepts a bare query
 * string ("?a=1") or a full URL.
 */
export function parseNewLogoParam(search: string | null | undefined): 'on' | 'off' | null {
  if (!search) return null
  const v = searchOf(search).get(NEW_LOGO_PARAM)
  if (v === '1') return 'on'
  if (v === '0') return 'off'
  return null
}

/** True when a Cookie header / document.cookie string has afa_newlogo=0 (fallback to the old logo). */
export function readNewLogoOffCookie(cookieString: string | null | undefined): boolean {
  if (!cookieString) return false
  return cookieString.split(';').some((part) => {
    const [k, ...rest] = part.trim().split('=')
    return k === NEW_LOGO_COOKIE && rest.join('=') === '0'
  })
}

/** The document.cookie string that applies a URL instruction. */
export function newLogoCookieString(instruction: 'on' | 'off'): string {
  return instruction === 'off'
    ? `${NEW_LOGO_COOKIE}=0; path=/; max-age=${NEW_LOGO_MAX_AGE_S}; samesite=lax`
    : `${NEW_LOGO_COOKIE}=; path=/; max-age=0; samesite=lax`
}

/**
 * Is the new logo ON for this page? The URL wins over the cookie (so the
 * very page that carries ?newlogo=0 already shows the old logo). ON by
 * default; OFF only with ?newlogo=0 or cookie afa_newlogo=0.
 */
export function isNewLogoOn(cookieString: string | null | undefined, search?: string | null): boolean {
  const p = parseNewLogoParam(search)
  if (p === 'on') return true
  if (p === 'off') return false
  return !readNewLogoOffCookie(cookieString)
}

/**
 * The same rule as isNewLogoOn, as a browser JS expression for the inline
 * pre-hydration scripts in src/app/layout.tsx (one shared copy, so the two
 * scripts can never disagree). Evaluates to true/false.
 */
export const NEW_LOGO_ON_INLINE_JS =
  "(function(){var m=/[?&]newlogo=([01])(&|#|$)/.exec(location.search);return m?m[1]==='1':!/(^|;\\s*)afa_newlogo=0(;|$)/.test(document.cookie)})()"

/** True when the URL carries intro=force (lets e2e see the intro). */
export function isIntroForced(search: string | null | undefined): boolean {
  if (!search) return false
  return searchOf(search).get('intro') === 'force'
}

/**
 * Should the intro overlay play? Only with the preview ON, once per
 * browser session, and never under automation (navigator.webdriver)
 * unless the URL forces it.
 */
export function shouldShowLogoIntro(opts: {
  on: boolean
  webdriver: boolean
  search: string | null | undefined
  seenThisSession: boolean
}): boolean {
  if (!opts.on) return false
  const forced = isIntroForced(opts.search)
  if (opts.webdriver && !forced) return false
  if (forced) return true
  return !opts.seenThisSession
}

// Round 2 (Hitesh, 6 Dec): the favicon swap is done server-side in
// src/proxy.ts. A runtime <link> swap loses to Next's file-convention
// icons (src/app/favicon.ico, src/app/icon.svg), the metadata.icons links
// and the browser's favicon cache. With cookie afa_newlogo=1 the proxy
// rewrites these icon URLs to the v2 files (Cache-Control: no-store);
// with no cookie it leaves them untouched. The root layout stays static.
// PWA/manifest icons (icon-192x192, icon-512x512, maskable) are NOT here:
// they wait for the final traced files (~5 Jan).
export const NEW_LOGO_ICON_REWRITES: Readonly<Record<string, string>> = {
  '/favicon.ico': NEW_LOGO_ASSETS.favicon32,
  '/icon.svg': NEW_LOGO_ASSETS.favicon32,
  '/favicon-16x16.png': NEW_LOGO_ASSETS.favicon16,
  '/favicon-32x32.png': NEW_LOGO_ASSETS.favicon32,
  '/apple-touch-icon.png': NEW_LOGO_ASSETS.appleTouch,
}

// New-logo "small mark" icon set (scripts/gen-newlogo-icons.py, approved
// 13 Dec). With the preview ON, an inline script in the root layout
// rewrites the href of every <link rel~="icon"> and the apple-touch-icon
// to these files, client-side (the root layout stays static: no server
// cookie read). OFF -> links untouched. Manifest/PWA and native Android
// icons switch only when the new logo becomes the default.
export const NEW_LOGO_NEWMARK_ICONS = {
  favicon16: '/brand/newmark/favicon-16.png',
  favicon32: '/brand/newmark/favicon-32.png',
  faviconIco: '/brand/newmark/favicon.ico',
  appleTouch: '/brand/newmark/apple-touch-icon.png',
  icon192: '/brand/newmark/icon-192.png',
  icon512: '/brand/newmark/icon-512.png',
} as const

/**
 * Which newmark file replaces a <link rel~="icon"> with this href/sizes.
 * Mirrored by the inline script in src/app/layout.tsx.
 */
export function newmarkIconFor(href: string, sizes: string | null | undefined): string {
  const path = href.split('#')[0].split('?')[0]
  if (/\.ico$/.test(path)) return NEW_LOGO_NEWMARK_ICONS.faviconIco
  if (sizes === '16x16') return NEW_LOGO_NEWMARK_ICONS.favicon16
  if (sizes === '192x192') return NEW_LOGO_NEWMARK_ICONS.icon192
  if (sizes === '512x512') return NEW_LOGO_NEWMARK_ICONS.icon512
  return NEW_LOGO_NEWMARK_ICONS.favicon32
}

/**
 * The v2 file a browser-icon URL maps to, or null when the path is not a
 * swapped icon. Pathname only: Next appends ?<hash> to /icon.svg and
 * /favicon.ico, the query is ignored. Exact match, case-sensitive.
 */
export function newLogoIconTarget(pathname: string | null | undefined): string | null {
  if (!pathname) return null
  const path = pathname.split('?')[0].split('#')[0]
  return Object.prototype.hasOwnProperty.call(NEW_LOGO_ICON_REWRITES, path) ? NEW_LOGO_ICON_REWRITES[path] : null
}

// Intro timing (Hitesh, 12 Dec: match the Gemini reference video,
// docs/brand/intro-ref/). Phone ("spotlight") and desktop ("open") share
// one sequence, in ms from the moment the animation starts:
//   0-600 lit theatre, 600-1000 house lights down (dark stage + lamp beam),
//   1000-1300 logo as a gold outline, 1300-1600 colours fill,
//   1400-1800 thin gold ring draws, 1800-2400 wordmark + tagline,
//   2200-2800 birds lift off up-right; the fade starts at 2600 (gone ~3 s).
// The CSS keyframes in src/components/brand/logoStage.module.css follow
// these numbers; scripts/new-logo-preview.test.ts checks the budget.
export type LogoIntroVersion = 'spotlight' | 'open'
export const LOGO_INTRO_SEQUENCE_MS = {
  litEnd: 600,
  darkDone: 1000,
  outlineDone: 1300,
  ringStart: 1400,
  colourDone: 1600,
  wordsStart: 1800,
  birds: 2200,
  lockupDone: 2600,
} as const
export const LOGO_INTRO_FADE_MS = 400
/** From mount to the start of the fade, whatever happens (preload stalls). */
export const LOGO_INTRO_HARD_CAP_MS = 4600
export const LOGO_INTRO_REDUCED_HOLD_MS = 1000
/** When the fade starts, counted from the moment the animation starts. */
export const LOGO_INTRO_END_AFTER_PLAY_MS: Readonly<Record<LogoIntroVersion, number>> = {
  spotlight: LOGO_INTRO_SEQUENCE_MS.lockupDone,
  open: LOGO_INTRO_SEQUENCE_MS.lockupDone,
}

/** Which intro version plays: phone (< 760 px) or desktop. */
export function logoIntroVersion(phone: boolean): LogoIntroVersion {
  return phone ? 'spotlight' : 'open'
}

/** Ms from the animation start until the fade begins. */
export function logoIntroCloseAfterMs(version: LogoIntroVersion, reducedMotion: boolean): number {
  return reducedMotion ? LOGO_INTRO_REDUCED_HOLD_MS : LOGO_INTRO_END_AFTER_PLAY_MS[version]
}
