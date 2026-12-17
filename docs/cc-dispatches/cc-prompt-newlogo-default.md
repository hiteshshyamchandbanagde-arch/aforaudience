# CC dispatch: make the arch-A logo the DEFAULT (Hitesh, 13 Dec 2026)

> **New branch `feat/newlogo-default` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you touch + `npx tsc --noEmit`. No local Playwright.

## Decision
Hitesh, 13 Dec: the new arch-A logo (intro #810, header #811, icons #814 — today behind `?newlogo=1`) becomes the **default for everyone** on QA, and reaches prod with the next release he approves. **Red "A" in AforAudience stays — never change it.**

## Facts
- Switch logic: `src/lib/new-logo-preview.ts` (`isNewLogoOn`, cookie `afa_newlogo`, param `newlogo`), inline scripts in `src/app/layout.tsx` (~L412, ~L480), `NewLogoProvider`, `LogoIntro`, header components (`HomeHeader`, `SiteNav`, `MobileTopBar`, `DashboardShell`), loader.
- New icon set: `public/brand/newmark/*` (generator `scripts/gen-newlogo-icons.py`). Current default icons (Spotlight & Crowd, `scripts/gen-pwa-icons.py`): `public/icon-192x192.png`, `icon-512x512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-16x16.png`, `favicon-32x32.png`, `src/app/favicon.ico`, `src/app/icon.svg`; manifest `src/app/manifest.ts`.

## Do
1. **Default ON:** `isNewLogoOn` → true unless `?newlogo=0` or cookie `afa_newlogo=0`. Keep `?newlogo=0` working as an emergency fallback to the old logo (sets cookie 0). Update the inline layout scripts to the same rule (one shared regex/const). The intro still plays once per session and is skipped under `navigator.webdriver` unless `?intro=force` — unchanged.
2. **Icons become the defaults:** regenerate the standard files listed above from the newmark source (extend `scripts/gen-newlogo-icons.py` with a `--default` mode writing the same filenames/sizes; `icon.svg` → a PNG-embedding SVG or remove it if Next then falls back to favicon.ico — pick the simpler, note it). Manifest keeps its paths (now newmark art). Keep `scripts/gen-pwa-icons.py` but mark it legacy in its docstring. With the default ON, the client-side icon swap (#814) becomes a no-op — remove it or leave it harmless; with `?newlogo=0` the old art is no longer available as files → acceptable: fallback only switches header/intro/loader, note it.
3. **Not in this run:** native `android/` / `ios/` icons + splash (need an APK/IPA release — list exact res folders to change in the status file); intro audio (separate ticket).
4. **Tests (T1/T2):** update `scripts/new-logo-preview.test.ts` + `scripts/newlogo-icons.test.ts` to the new default (ON by default, `=0` off; default icon files now match newmark hashes) — each change justified in the status file, no loosening. Update `e2e/new-logo-preview.spec.ts` / `e2e/brand-logo.spec.ts` / `e2e/newlogo-icons.spec.ts` for the new default. **Screenshot baselines elsewhere that show the header will change:** do NOT regenerate them blind in this run — list in the status file which `*-snapshots` specs render the header/logo (grep), so chat can run the full suite and regenerate only those whose diff is logo-only (Rule 4 follow-up).
5. Docs: `docs/design.md` brand section — arch-A is default from this PR; `?newlogo=0` fallback; native icons pending.

## Finish
Status file: pushed head, before/after self-tests, list of header-bearing snapshot specs, native res list. Human check (Hitesh): qa without any flag — intro once per session, header, tab icon, loader, login/register, footer, on phone + desktop.
