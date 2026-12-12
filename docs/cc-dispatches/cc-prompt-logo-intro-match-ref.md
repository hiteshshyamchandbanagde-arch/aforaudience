# CC dispatch: PR #810 intro — make it MATCH the Gemini reference (Hitesh, 12 Dec 16:31: "doesn't match the Gemini video")

> **Continue on `feat/logo-intro-spotlight`** (`git fetch && git checkout feat/logo-intro-spotlight && git reset --hard origin/feat/logo-intro-spotlight && git merge --no-edit origin/qa`). Small chunks, commit + push after each; every commit except the last ends with `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Run only `e2e/new-logo-preview.spec.ts` + `scripts/new-logo-preview.test.ts`.

## 0. Check real data first
Open and LOOK at all of `docs/brand/intro-ref/frame-*.jpg` (Gemini video, the target) and the two clean plates in `docs/brand/intro-ref/plates/`. Then render our current phone intro locally (`?newlogo=1&intro=force`, 390x844) and screenshot at 0.3 / 1.0 / 1.6 / 2.2 / 2.8 s. Write in the status file, frame by frame, how ours differs from the reference. Today's known gaps:
1. Opening is an abstract amber haze; reference opens on a **real lit theatre** (rigging lights, stage, red seats).
2. Our beam is wide and soft; reference has a **narrow crisp beam from a visible lamp at the top centre**.
3. Our logo comes in pale/washed out (cream-pink) under the light; reference logo is **rich gold + saturated terracotta**.
4. Reference draws the logo first as a **thin gold outline** (frame-3), then fills to full colour.
5. Reference has a **thin gold ring** around the logo (decorative, intro only — the mark itself stays untouched).
6. Reference wordmark is **smaller**, serif, "Afor" in gold + "Audience" in cream, tagline small in gold below; ours is very large white.
7. Reference keeps the **dark stage + faint seat silhouettes** at the bottom behind the logo.

## Build (phone "spotlight" version AND desktop "open"; preview-only `?newlogo=1`)
- Move the plates to `public/brand/v2/intro-theatre-lit.webp` and `public/brand/v2/intro-stage-dark.webp` (as-is; already watermark-free). Preload them with the other intro artwork.
- **0–0.6 s:** `intro-theatre-lit` full-bleed (`object-fit: cover`, centred).
- **0.6–1.0 s:** crossfade to `intro-stage-dark` (house lights down). Keep our particle canvas but match the reference: few, small, slow gold specks inside the beam only.
- **1.0–1.6 s:** the real logo appears as a **gold outline** first, then fills to full colour (use the existing layers; the "outline" can be the `gold` layer alone / a gold glow pass — **never redraw the mark**). Make sure it is **not washed out**: no white/cream overlay on top of the logo, full-opacity colours, the beam sits *behind* the logo.
- **1.4–1.8 s:** a **thin gold ring** (token gold, ~1.5 px at 390 px width, radius ≈ 0.62 × logo height) draws around the logo (stroke-dashoffset).
- **1.8–2.4 s:** wordmark + tagline fade up below, sized and spaced like frame-4/5. Wordmark colours: **"A" in the brand red (`--afa-brand-mark`)**, "for" in gold, "Audience" in cream (Hitesh wants the red A kept); tagline small gold. Real fonts, tokens only.
- **2.2–2.8 s:** birds lift off up-right (as reference frame-6). Fade into the page by ≈ 3.0 s.
- Keep: Skip / Esc / tap, once per session, reduced motion (final frame ~1 s), webdriver rule, hard cap ≤ 4.6 s, transform/opacity animation only.

## Verify (mandatory)
Re-screenshot ours at the same 5 timestamps and put them next to the reference frames in the status file (paths of committed comparison images under `docs/brand/intro-ref/ours/`). Each of the 7 gaps must be marked fixed. Update the 390/1440 final-frame baselines (justify). tsc, eslint, design-token checker clean.

## Finish
Status file: pushed head, gap table before/after, files. **Human check (Hitesh):** branch preview `?newlogo=1&intro=force` on phone — does it now feel like the Gemini video?
