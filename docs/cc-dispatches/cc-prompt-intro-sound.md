# CC dispatch: logo intro sound, muted by default (GEN-2612-003)

> Branch **`feat/intro-sound`** (exists on origin, already holds the audio asset; check it out, don't recreate it). Base `origin/qa`. 40-min limit. Small edits, commit + push after each; every commit except the last of the run ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. Don't open a PR (chat does). Don't run the whole e2e suite: only the specs touched here.

Hitesh approved the sound and this build on 15 Dec. Sound = `public/brand/v2/intro-sound.mp3` (4.5 s, 46 KB). Don't re-encode or replace it.

## 0. Check first
Read `src/components/brand/LogoIntro.tsx`, `src/components/brand/LogoStage.tsx`, `src/lib/new-logo-preview.ts`, `scripts/new-logo-preview.test.ts`, `e2e/new-logo-preview.spec.ts`. If anything below contradicts the real code, say so in the status file and take the smallest safe route.

## 1. Behaviour
- **Muted by default.** First-time visitors hear nothing and the MP3 is **not downloaded** until sound is wanted (no preload).
- **Sound button** next to Skip, at least 44x44 px, same look as Skip (use the shared `Button` and existing tokens/icon style; inline SVG speaker icon, no emoji glyph). `aria-pressed`, accessible name "Turn sound on" / "Turn sound off", `data-testid="logo-intro-sound"`. Its click must not bubble to the overlay (a tap on the overlay closes the intro). Initial focus stays on Skip. Must not overlap Skip or the lockup at 360, 390 and 1440 px.
- **Turning sound on replays the intro once from the start, with sound.** Reason: the intro is only ~3 s and the main hit is early, so joining midway would miss it. Restart the animation and its close timer and the hard cap from the tap. At most one replay per intro; later taps only mute/unmute.
- **Sync:** the hit is at 0.8 s in the file and the gold outline starts at `LOGO_INTRO_SEQUENCE_MS.darkDone` (1000 ms), so audio starts **200 ms** after the animation starts. Put the numbers in `new-logo-preview.ts` as constants with a pure helper (offset derived from `darkDone` minus the hit time), not inline. Call `play()` inside the tap handler so iOS Safari allows it (e.g. start the element inside the gesture and handle the 200 ms there); don't lose the user activation in a timer.
- **Remembered choice:** localStorage key `afa_logo_intro_sound` = `on` / `off`, read/written in try/catch. When `on`, the next intro tries to play with sound by itself. If the browser blocks it (`play()` rejects), stay silent, show the button as off, **don't** overwrite the stored choice, and never log an error or delay the intro.
- **End:** on the normal close the rest of the sound rings out while the page opens. **Skip, Esc or a tap on the overlay stops it at once.** Muting stops it at once. Also stop on `pagehide`, when the tab is hidden, and on unmount. Never loops; never two copies playing.
- **Audio never affects the intro:** a slow, missing or failed file must not delay the start, close or scroll/focus restore. With no tap, timings are exactly as today (gone in ~3 s, within 5 s at worst).
- Reduced motion: no sound button, no sound. Unchanged otherwise.
- `LogoStage` is shared with the loader: don't change the loader.

## 2. Tests (permanent)
- `scripts/new-logo-preview.test.ts`: offset helper (200 ms), stored-choice parsing (missing / `on` / `off` / junk → off), file exists and is <= 50 KB.
- `e2e/new-logo-preview.spec.ts` (or a sibling spec), 390 and 1440, using `?intro=force` and a stubbed `HTMLMediaElement.prototype.play/pause`: muted by default and **no request** for the MP3; tap → plays, request made, animation restarts once, choice stored; Skip stops it; natural close does not stop it; rejected `play()` → button off, stored choice kept, intro still closes; second tap mutes; reduced motion has no button.
- Screenshot baselines: the intro now has one more button. If an existing baseline changes **only** because of it, refresh that baseline and justify it in the status file. No other baseline may change.
- tsc, eslint on touched files, design-token checker, unit self-tests green.

## 3. Docs
Short entry in `docs/design.md` (behaviour, key, sync rule, asset origin: first 4.5 s of Hitesh's Gemini-generated video).

## 4. Status file
Files changed, tests added with before/after, baselines touched and why, anything not done, Human check: sound on Android Chrome and iPhone Safari (including the iPhone silent switch), phone speaker and earphones, button position.
