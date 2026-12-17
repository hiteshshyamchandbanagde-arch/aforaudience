# CC dispatch: new-logo intro — replace the phone "Curtain rise" with "House lights down" (Hitesh, 12 Dec: curtain intro "looks very old school"; chose option 1)

> **New branch `feat/logo-intro-spotlight` off `origin/qa`.** Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]` (AGENTS.md). 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Run only the brand specs listed below, not the full suite.

## 0. Check real data first (Hitesh rule, 12 Dec)
Before writing code, read and note in the status file: `src/components/brand/LogoIntro.tsx`, `LogoStage.tsx`, `logoStage.module.css`, `src/lib/new-logo-preview.ts`, `e2e/new-logo-preview.spec.ts`, `e2e/brand-logo.spec.ts`, and the reference frames `docs/brand/intro-ref/frame-*.jpg` (Gemini video Hitesh liked; view them). Confirm which `LogoStageVersion` the phone and desktop intros use today and what the "open" version already does (beam + particles canvas), so you reuse it instead of rebuilding.

## Scope (preview only — `?newlogo=1`; nothing changes for users with the preview OFF)
Replace the phone intro version `"curtain"` (full-screen curtain panels / valance) with a new version **`"spotlight"`** that matches the reference frames:
1. **0–0.5 s** warm, softly lit stage haze (amber, low contrast) — use tokens, no new raw colours.
2. **0.5–0.9 s** "house lights down": haze dims to the near-black surface.
3. **0.9–1.2 s** one soft gold beam from the top centre switches on (reuse the existing beam + particle canvas; **halve the particle count/opacity** vs today — the logo is the hero).
4. **1.2–2.0 s** the real logo assembles inside the beam from the existing layers (`NEW_LOGO_ASSETS.base` / `curtain` / `gold`): a gold sweep/trace then the colours settle. **Use only the existing artwork files — never redraw the mark** (trademark: the logo must stay pixel-identical).
5. **2.0–2.6 s** the three birds (`birds[]`) lift off up-right; **wordmark "AforAudience" + tagline "Where Art Finds Its Crowd" fade in below** (stacked lockup — real site fonts/tokens, no text in images).
6. Fade into the page so the overlay is gone by **≈3.0 s** (lower `END_AFTER_PLAY_MS` for the phone version accordingly; keep `HARD_CAP_MS` ≤ 4.6 s).
- **No circle/ring around the logo** (it is not part of the mark).
- Keep everything else as is: once per session, Skip button (44 px) / Esc / tap skips, scroll lock + focus return, reduced-motion = finished lockup ~1 s then fade, never under `navigator.webdriver` unless `intro=force`, preload wait.
- Desktop ("open"): align it to the same sequence (dim → beam → logo → birds → side-by-side lockup + tagline), same timing and halved particles, so both feel like one brand. If that turns out bigger than a small change, do phone only and say so in the status file.
- Remove the curtain-panel/valance code and its CSS. **Do NOT delete `curtain.webp`** — it is a layer of the logo itself.
- Animate with transform/opacity only (GPU-friendly); must stay smooth on low-end Android.

## Tests (T1)
- Update `e2e/new-logo-preview.spec.ts` (and only what's needed): with `?newlogo=1&intro=force` at 390 and 1440 — intro shows, no curtain panels in the DOM, logo layers + wordmark + tagline present at the end state, Skip works, overlay gone within 5 s; reduced-motion path. Screenshot baselines for the final frame at 390 and 1440 (justify baseline changes in the status file).
- Any pure timing/sequence helper you add gets a small unit self-test in `scripts/*.test.ts`.
- tsc, eslint on touched files, design-token checker clean (no raw colours).

## Finish
Status file: pushed head, files changed, what was removed, before/after of the specs. **Human check (Hitesh, real phone + desktop, `https://qa.aforaudience.com/?newlogo=1&intro=force`):** feel of the sequence, logo exact, birds, wordmark/tagline, smoothness on his Android.
