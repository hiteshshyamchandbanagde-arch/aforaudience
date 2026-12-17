# CC dispatch: new logo preview, round 2 (Hitesh's review, 6 Dec 23:58 IST)

> **Continue on `feat/new-logo-preview`** (`git fetch && git checkout feat/new-logo-preview && git reset --hard origin/feat/new-logo-preview`). Small chunks, commit + push after each (AGENTS.md). 60-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Run NO Playwright/e2e** (Hitesh: no e2e without his OK): unit tests, tsc, eslint, design-tokens checker only. Don't open a PR. Everything stays **behind the switch, OFF by default**: no change to existing baselines, `src/lib/brand-logo.ts`, PWA icons, the offline page or posters.

Hitesh viewed the preview: intro and header mark OK. Three changes:

## 1. Header mark ~20–25% larger (commit 1)
`NewLogoMark` in SiteNav, HomeHeader, MobileTopBar and DashboardShell: about 22% bigger (the arch detail is too small to read). It must not change the header's height or push the wordmark/nav out of line at 390 and 1440. If the header can't grow, let the mark overhang its box slightly (negative margin) rather than resize the bar. List the old and new px per spot in the status file.

## 2. Favicon swap does not work (commit 2–3)
With `?newlogo=1` the tab still shows #799's icon. The runtime `<link>` swap in `NewLogoProvider` loses to Next's file-convention icons (`src/app/favicon.ico`, `src/app/icon.svg`) and the `metadata.icons` links, plus the browser's favicon cache.
Fix it server-side, **without making the root layout dynamic** (no `cookies()` in `layout.tsx` metadata: that would turn every page dynamic). Preferred: in the existing middleware/proxy (check which this Next version uses, see AGENTS.md), when cookie `afa_newlogo=1` is set, **rewrite** `/favicon.ico`, `/icon.svg`, `/favicon-16x16.png`, `/favicon-32x32.png`, `/apple-touch-icon.png` (and any hashed `/icon*` route Next emits for the app icon) to the `public/brand/v2/` files, with `Cache-Control: no-store` on those responses; no cookie = untouched. Keep the runtime swap only if it still helps; remove it if not. Unit-test the path to v2 mapping helper (pure function) in `scripts/new-logo-preview.test.ts`.
Status file: how Hitesh sees it (a hard refresh or a new tab may be needed once, say which).

## 3. Rest of the in-app brand spots behind the switch (commit 4–5)
Swap to the v2 mark when ON: the **footer** brand mark, **login and register** pages (and any other auth page showing the mark), and any other in-app place rendering the current mark (grep the old mark's component/SVG usage; list every spot found and what you did). **Not now** (they wait for the final traced files, ~5 Jan): posters (`src/app/api/posters/poster-logo.tsx`), offline page, PWA/manifest icons.

## Tests and finish
Extend `e2e/new-logo-preview.spec.ts` (committed, **not run**): with `?newlogo=1` the footer and login show the v2 mark, `/favicon-32x32.png` returns the v2 bytes; with no flag, the old ones. tsc, eslint (touched files; the pre-existing `MobileTopBar.tsx:84` error is known, don't count it), checker green, all script tests pass.
**Human check for Hitesh:** branch preview with `?newlogo=1`, phone + desktop: header mark size, favicon in the tab, footer, login/register.
