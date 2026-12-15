# CC dispatch: intro sound sync fix (GEN-2612-003, PR #824)

> Branch **`feat/intro-sound`** (PR #824, exists). 30-min limit. Small edits, commit + push after each; every commit except the last ends with `[wip]`. **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*` or `e2e/impact-map.json`.** Follow `docs/testing-rules.md`. Don't run the whole e2e suite, only the intro specs.

Hitesh, on his phone (15 Dec): the audio lags; the bird sound plays on the landing page instead of during the intro.

Cause 1 (fixed by chat in the asset): wings sat 0.8 s after the birds. The new `public/brand/v2/intro-sound.mp3` is 3.1 s and **cut to the intro's own timeline**: file 0 s = animation start; hit swells from 0.7 s and peaks around `darkDone` (1000 ms); wings from 2.2 s = `LOGO_INTRO_SEQUENCE_MS.birds`; faded out by about 3.0 s as the overlay goes. Don't re-encode it.
Cause 2 (this dispatch): the replay starts the animation at the tap while the MP3 is still downloading/decoding, and then rewinds (`currentTime = 0`) and unmutes at +200 ms. On a phone both make the sound late.

## Change (`LogoIntro.tsx`, `new-logo-preview.ts`)
1. **No more 200 ms offset, muted pre-play, or rewind at the offset.** Audio position must equal animation time. Remove `logoIntroSoundOffsetMs` / `LOGO_INTRO_SOUND_HIT_MS` and their unit test; justify in the status file (the asset's timeline changed).
2. **Tap to turn sound on:** call `play()` inside the tap, unmuted, from 0. Restart the animation **when the audio really starts** (`playing` event), so both start together. Wait at most **800 ms** for it; then start the animation anyway. While waiting keep the current frame (no flash/blank), and make sure the old close timer/hard cap can't close the intro. The hard cap restarts from the animation restart.
3. **Late or drifted audio:** if sound starts after the animation (the cap was hit, or remembered `on`), on `playing` set `currentTime` to the animation's elapsed time once if they differ by more than 80 ms. If the animation is already past `lockupDone`, don't start the sound at all: **never begin sound on the landing page**.
4. **Remembered `on`:** create the audio at mount so it loads alongside the artwork; start it together with the animation, still never delaying that first intro.
5. **End:** on natural close fade the volume to 0 over `LOGO_INTRO_FADE_MS` (iOS ignores `volume`, so also `pause()` when the phase becomes `done`). No sound after the overlay is gone. Skip, Esc, tap, mute, pagehide, hidden tab: stop at once, as now.
6. Everything else unchanged: muted default, no download before sound is wanted, one replay, blocked `play()` keeps the stored choice, reduced motion has no sound.

## Tests
Update the specs whose rule changed (natural close now **ends** the sound; justify). Add: slow MP3 (route delayed 500 ms) → animation restarts only after audio starts; very slow MP3 (3 s) → intro still closes on time and no sound plays after it is gone; audio position vs animation elapsed within 150 ms in real Chromium with the real file (`--autoplay-policy` default, real click), report the measured number; paused once the overlay is gone. Unit: file exists, <= 50 KB. tsc, eslint, token checker, unit tests green. Update the `docs/design.md` entry.

## Status file
Measured drift, files, tests before/after, test changes justified, Human check: phone speaker + wired/Bluetooth earphones, Android Chrome, iPhone Safari.
