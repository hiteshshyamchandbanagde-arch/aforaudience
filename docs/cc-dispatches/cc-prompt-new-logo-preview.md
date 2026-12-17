# CC dispatch: new logo + intro animation, behind a preview switch (QA look only)

> **Continue on `feat/new-logo-preview`** (chat pushed the assets: `git fetch && git checkout feat/new-logo-preview && git reset --hard origin/feat/new-logo-preview`). Small chunks, commit + push after each (AGENTS.md). 60-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Run NO Playwright/e2e** (Hitesh, 6 Dec: no e2e without his OK) — unit tests, tsc, eslint, design-tokens checker only. Don't open a PR.

Hitesh chose a new logo on 6 Dec (arch-A with terracotta curtains, gold ribbon, three birds) and wants to **see it working**. It ships behind a **preview switch, OFF by default**, so QA, prod, every existing test and every screenshot baseline stay exactly as they are. Not the final logo files: these are web-sized cut-outs of the AI artwork; the traced vector replaces them later. **Do not touch `src/lib/brand-logo.ts`, `scripts/brand-logo.test.ts`, `e2e/brand-logo.spec.ts`, PWA icons, the offline page or any baseline.**

## Assets (already on the branch, `public/brand/v2/`)
`gold.webp`, `curtain.webp`, `base.webp` (gold+curtains, used as the shimmer mask), `bird1-3.webp` (cut-outs), `mark-512.png` / `mark-96.png` (whole mark, transparent), `favicon-16/32.png`, `apple-touch-180.png`, `icon-192/512.png`. Layer box is 740×770 (the webp are 600 px wide, same ratio). Bird placement (left/top/width as % of the box): b1 54.32/1.69/13.65, b2 57.03/10.26/22.84, b3 84.05/25.97/12.03.

**Motion reference:** `docs/brand/logo-animation-reference.html` (approved by Hitesh; it names the layers `*.png` at 740 px; map them to the webp above). Port its CSS/JS faithfully: three versions, **Opening night**, **Curtain rise**, **Loader**.

## 1. The switch (commit 1)
- `src/lib/new-logo-preview.ts`: `?newlogo=1` on any URL sets cookie `afa_newlogo=1` (path /, 30 days); `?newlogo=0` clears it. `isNewLogoOn()` reads it. Pure helpers for parsing so they can be unit-tested.
- A small client provider in `src/app/layout.tsx` exposing `useNewLogo()`. When ON it also swaps `<link rel=icon>` / apple-touch at runtime to the v2 files. OFF = renders nothing extra.

## 2. Logo swap when ON (commit 2)
Header/brand spots render `/brand/v2/mark-96.png` (sized like today's mark, `alt=""` where the wordmark text is beside it) instead of the current SVG mark: `SiteNav`, `HomeHeader`, `mobile/MobileTopBar`, `DashboardShell`. Others stay as they are for now; list them in the status file.

## 3. Intro overlay when ON (commits 3–4)
`src/components/brand/LogoIntro.tsx` (+ CSS module): full-screen, once per browser session (`sessionStorage`), on the first page load.
- Phone (< 760 px): **Curtain rise**, stacked lockup. Desktop: **Opening night**, side-by-side lockup with tagline "Where Art Finds Its Crowd". Wordmark "AforAudience", first A terracotta, the site's serif.
- Ends by fading out (~0.4 s) into the page. A visible **Skip** button (44 px, focusable, Esc and tap-anywhere also skip). Body scroll locked while it shows; focus returned after.
- `prefers-reduced-motion`: show the finished lockup ~1 s, fade, no motion.
- Never shows when `navigator.webdriver` is true, unless the URL has `intro=force` (for the test below). Never blocks interaction longer than 5 s.
- Dust canvas: pause on `visibilitychange`, stop when the overlay closes.

## 4. Loader when ON (commit 5)
`BrandLoader` renders the **Loader** version (static mark, birds circling, "Finding shows near you" breathing) when ON; unchanged when OFF.

## 5. Tests (T1) and checks (commit 6)
- Unit `scripts/new-logo-preview.test.ts` (in the existing scripts CI loop): param/cookie parsing, OFF by default, `?newlogo=0` clears, webdriver guard + `intro=force`. Must fail before the helper exists.
- e2e spec `e2e/new-logo-preview.spec.ts` (committed, **not run** here): with `?newlogo=1&intro=force` the intro shows, Skip closes it, header shows the v2 mark, at 390 and 1440; with no flag nothing changes. No screenshot baselines (artwork is temporary).
- tsc, eslint (touched files), design-tokens checker green. Use existing `--afa-*` tokens for colours; if the animation needs a literal (light rgba for the beam/sheen), use the checker's existing allowance mechanism and say which in the status file.

## Finish
Status file: done items, pushed head, tests before/after, the swapped components, anything left. **Human check for Hitesh:** open the branch's Vercel preview with `?newlogo=1` on phone and desktop: intro plays once, Skip works, header logo, favicon, a loading state.
