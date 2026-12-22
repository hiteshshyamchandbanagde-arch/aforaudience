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
 * S1 (22 Dec 2026) - is this page load a return / redirect inside the app,
 * not a real first visit? True for the Razorpay OAuth return (the callback
 * redirects to ?razorpay=connected|denied|failed, and Razorpay's own pages
 * are the referrer) and for any load whose referrer is this same site (an
 * in-app redirect, e.g. in a fresh tab where sessionStorage is empty).
 * The intro never plays on such a load.
 */
export function isInAppReturn(
  search: string | null | undefined,
  referrer: string | null | undefined,
  origin: string | null | undefined
): boolean {
  if (search && searchOf(search).has('razorpay')) return true
  if (!referrer) return false
  try {
    const r = new URL(referrer)
    if (origin && r.origin === origin) return true
    return r.hostname === 'razorpay.com' || r.hostname.endsWith('.razorpay.com')
  } catch {
    return false
  }
}

/** isInAppReturn as a browser JS expression for the pre-hydration cover script. */
export const IN_APP_RETURN_INLINE_JS =
  "(function(){if(/[?&]razorpay=/.test(location.search))return true;var r=document.referrer;if(!r)return false;try{var u=new URL(r);return u.origin===location.origin||u.hostname==='razorpay.com'||/\\.razorpay\\.com$/.test(u.hostname)}catch(e){return false}})()"

/**
 * Should the intro overlay play? Only with the preview ON, once per
 * browser session, never on an in-app return (isInAppReturn), and never
 * under automation (navigator.webdriver) unless the URL forces it.
 */
export function shouldShowLogoIntro(opts: {
  on: boolean
  webdriver: boolean
  search: string | null | undefined
  seenThisSession: boolean
  inAppReturn?: boolean
}): boolean {
  if (!opts.on) return false
  const forced = isIntroForced(opts.search)
  if (opts.webdriver && !forced) return false
  if (forced) return true
  if (opts.inAppReturn) return false
  return !opts.seenThisSession
}

// New-logo "small mark" icon set (scripts/gen-newlogo-icons.py, approved
// 13 Dec), the source art. Since 13 Dec it is also written to the default
// icon filenames (gen-newlogo-icons.py --default), so no runtime swap is
// needed. Native Android/iOS icons follow with the next app release.
export const NEW_LOGO_NEWMARK_ICONS = {
  favicon16: '/brand/newmark/favicon-16.png',
  favicon32: '/brand/newmark/favicon-32.png',
  faviconIco: '/brand/newmark/favicon.ico',
  appleTouch: '/brand/newmark/apple-touch-icon.png',
  icon192: '/brand/newmark/icon-192.png',
  icon512: '/brand/newmark/icon-512.png',
} as const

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

// Intro sound (GEN-2612-003, Hitesh 15 Dec 2026): 3.1 s, cut to the
// intro's own timeline (file 0 s = animation start: the hit peaks around
// darkDone, the wings come in at the birds, faded out by ~3 s). Audio
// position always equals animation time, so there is no offset. Muted by
// default and never downloaded until sound is wanted.
export const LOGO_INTRO_SOUND_SRC = '/brand/v2/intro-sound.mp3'
/** localStorage key for the visitor's choice: 'on' / 'off'. */
export const LOGO_INTRO_SOUND_KEY = 'afa_logo_intro_sound'
export const LOGO_INTRO_SOUND_MAX_BYTES = 50 * 1024
/** Longest wait after the tap for the audio to really start before the replay starts anyway. */
export const LOGO_INTRO_SOUND_WAIT_MS = 800
/** Audio vs animation drift that is corrected (once) when the sound starts late. */
export const LOGO_INTRO_SOUND_MAX_DRIFT_MS = 80

/** The stored choice: exactly 'on' means on; anything else (missing, junk) is off. */
export function parseLogoIntroSound(stored: string | null | undefined): 'on' | 'off' {
  return stored === 'on' ? 'on' : 'off'
}

// Dark status bar during the intro (GEN-2612-003, Hitesh 15 Dec 2026).
// The pre-hydration cover script inserts its OWN <meta name="theme-color">
// first in <head> (the browser uses the first one), with the cover's
// computed background, i.e. --afa-surface-inverse resolved at runtime (no
// hex here). Next's own theme-color meta(s) are never touched, so the
// resting colour, hydration and Next re-rendering its meta are unaffected,
// and taking ours out is all it needs to go back to the previous value,
// whatever that is. Taken out when the overlay starts to fade, on unmount,
// when LogoIntro decides "no intro", and by the cover's 5 s fallback when
// the intro never took over.
export const LOGO_INTRO_THEME_ATTR = 'data-afa-intro-theme'

/** Browser JS function expression: (coverElement) => inserts the dark meta. */
export const LOGO_INTRO_THEME_ON_INLINE_JS =
  "(function(c){var v=getComputedStyle(c).backgroundColor;if(!v||v==='transparent'||/^rgba\\(.*,\\s*0\\)$/.test(v))return;var h=document.head;if(!h||h.querySelector('meta[" +
  LOGO_INTRO_THEME_ATTR +
  "]'))return;var m=document.createElement('meta');m.setAttribute('name','theme-color');m.setAttribute('content',v);m.setAttribute('" +
  LOGO_INTRO_THEME_ATTR +
  "','1');h.insertBefore(m,h.querySelector('meta[name=\"theme-color\"]')||h.firstChild)})"

/** Browser JS function expression: () => removes the intro's dark meta. */
export const LOGO_INTRO_THEME_OFF_INLINE_JS =
  "(function(){var l=document.querySelectorAll('meta[" +
  LOGO_INTRO_THEME_ATTR +
  "]');for(var i=0;i<l.length;i++)l[i].parentNode.removeChild(l[i])})"

/** Client side of LOGO_INTRO_THEME_OFF_INLINE_JS: back to the previous theme colour. */
export function clearLogoIntroThemeColor(doc: Pick<Document, 'querySelectorAll'>): void {
  doc.querySelectorAll(`meta[${LOGO_INTRO_THEME_ATTR}]`).forEach((m) => m.remove())
}

/**
 * Client side of LOGO_INTRO_THEME_ON_INLINE_JS (same rules): LogoIntro
 * re-applies it on mount, so a remount (React's dev double effect) or a
 * page where the cover script didn't run still gets the dark status bar.
 * `colour` is a computed colour (the cover's background); empty or
 * transparent leaves the status bar alone.
 */
export function setLogoIntroThemeColor(doc: Document, colour: string): void {
  if (!colour || colour === 'transparent' || /^rgba\(.*,\s*0\)$/.test(colour)) return
  const head = doc.head
  if (!head || head.querySelector(`meta[${LOGO_INTRO_THEME_ATTR}]`)) return
  const m = doc.createElement('meta')
  m.setAttribute('name', 'theme-color')
  m.setAttribute('content', colour)
  m.setAttribute(LOGO_INTRO_THEME_ATTR, '1')
  head.insertBefore(m, head.querySelector('meta[name="theme-color"]') || head.firstChild)
}
