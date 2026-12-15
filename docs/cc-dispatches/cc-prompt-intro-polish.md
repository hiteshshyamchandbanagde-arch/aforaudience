# CC dispatch: intro polish, launch screen to landing page (GEN-2612-003, PR #824)

> Branch **`feat/intro-sound`** (PR #824, exists; head 969a51d). 40-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. Don't run the whole e2e suite, only the intro / manifest / theme-colour specs.

Hitesh tested 969a51d on his Android as an installed app (15 Dec): **audio is approved. Do not change the MP3, `LOGO_INTRO_SEQUENCE_MS`, the sound logic or any beat's timing.** Four visual fixes, approved by him:

## 1. Bug: the logo's inner feet are cut off in the intro (live on qa)
`logoStage.module.css`: `.gold` is masked by `conic-gradient(from 236deg at 50% 80%, #000 var(--afa-logo-a), transparent calc(var(--afa-logo-a) + 14deg))` and `@keyframes draw` ends at `--afa-logo-a: 262deg`. 262 + 14 = 276, so an 84deg wedge at the bottom is never revealed: the left inner foot has a jagged diagonal edge, the right one fades out. `gold.webp` / `base.webp` are complete.
Fix: the drawing must end with the whole arch revealed (360deg), same 1.0-1.3 s window. Check the start state still hides everything. The settled mark must match `base.webp`.

## 2. Stage fades in from black
When the animation starts, the lit theatre (`.haze`) fades from 0 to 1 over ~300 ms (inside the existing 0-600 ms window, then house lights down at 600 ms as now). Before `play`, the stage is plain `--afa-surface-inverse`, same as `#afa-logo-cover`, so cover -> stage has no colour jump. Applies to phone and desktop, first play and sound replay. While a sound replay waits for the audio the current frame stays, as now. Loader and reduced motion unchanged.

## 3. Launch screen blends with the icon
Installed-app launch screen = manifest `background_color` + icon. Background is `--afa-surface-page` (#141414), the icon's own square is #0A0A0A, so a box shows. Use `--afa-surface-inverse` (#0A0A0A) for the manifest background in `appChromeColors()`. Keep it token-driven. Don't change the icon files or the page background. Update the comment in `manifest.ts` and any test that pins the old token (justify: Hitesh's decision, 15 Dec). Check every other user of `appChromeColors().background` first.

## 4. Dark status bar during the intro
`<meta name="theme-color">` is the orange `--afa-fill-solid`. While the intro is showing it should be the `--afa-surface-inverse` colour, and go back to its **previous value** when the overlay starts to fade (normal close, Skip, Esc, tap) and on unmount.
- Set it in the same pre-hydration inline script that shows `#afa-logo-cover` (only when the cover shows), so there is no orange flash, and restore it there too if the 5 s fallback hides the cover without the intro running. Also restore it when LogoIntro decides "no intro".
- Resolve the colour from the token at runtime (computed style), no hard-coded hex. Handle a missing meta, more than one meta, and Next re-rendering it: it must never stay dark on the landing page. No hydration warning.
- The resting theme colour stays exactly as today.

## Tests
- Unit: the draw keyframe ends at 360deg; manifest background resolves to the inverse token.
- e2e (390 and 1440): settled intro (just before the fade): the inner feet are fully drawn, e.g. compare the rendered gold layer's lower band with `base.webp` (must fail on 969a51d, pass after); haze opacity near 0 at the start and near 1 by ~350 ms; theme-color is dark while the intro shows and back to the original after natural close, Skip, and when no intro plays.
- All existing intro + sound specs stay green, incl. the drift check. Refresh only baselines that change because of 1 or 2, and justify each.
- tsc, eslint, token checker, unit tests green. Update `docs/design.md`.

## Status file
Files, tests before/after, measured audio drift again, baselines touched and why, Human check list.
