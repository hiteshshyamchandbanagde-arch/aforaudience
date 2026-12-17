# CC dispatch: header logo lockup clean-up — new-logo preview only (Hitesh, 12 Dec: "proceed as an expert")

> **New branch `feat/header-lockup` off `origin/qa`** (after `git fetch`; if `feat/logo-intro-spotlight` is still open, do not touch its files: `LogoIntro.tsx`, `LogoStage.tsx`, `logoStage.module.css`). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]` (AGENTS.md). 30-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Run only the specs listed below.

## 0. Check real data first (Hitesh rule, 12 Dec)
Read and note in the status file: every place `NewLogoMark` renders next to the "AforAudience" wordmark (`grep -rn NewLogoMark src`: `HomeHeader.tsx`, the phone/tablet header used below 1024 px, `AuthBrandPanel.tsx`, auth pages, footer if any), how the wordmark is built in each (today `<span style={{color: var(--afa-brand-mark)}}>A</span>forAudience`), where the "Where Art Finds Its Crowd" tagline sits in each header, and `src/components/brand/NewLogoMark.tsx` sizing. Also `e2e/new-logo-preview.spec.ts` / `e2e/brand-logo.spec.ts` expectations.

## Problem (Hitesh's QA screenshot, desktop home header with ?newlogo=1)
1. The arch-"A" mark is followed by a red "A" in the wordmark → reads "A AforAudience" (double A).
2. The mark is too small for its detail (birds/curtains blur).
3. Header is crowded: tagline right next to the lockup (+ QA badge).

## Change — ONLY when the new-logo preview is ON (`useNewLogo()` true). Preview OFF must render exactly as today (prod unchanged).
1. **Plain wordmark next to the mark:** "AforAudience" in one colour (`--afa-text-primary`, same font/weight/size) — no separately coloured first "A" — in every lockup where `NewLogoMark` is shown. Keep the accessible name "AforAudience".
2. **Larger mark:** `NewLogoMark` 1.6em → about **2.1em** in headers (keep the header's height unchanged: adjust the negative block margins so the extra size overhangs, as round 2 did; check visually at 390 / 1024 / 1440). Keep the 96 px file (crisp up to ~48 CSS px at 2x); if it renders larger than that anywhere, use `mark-512` only via `srcSet` for 2x, never as the default `src`.
3. **Tagline out of the header:** hide "Where Art Finds Its Crowd" in the header(s) when the preview is ON. It stays on the home hero / intro / about page — do not remove it elsewhere.
4. Phone header: same lockup (mark + plain wordmark). If at 320 px width the lockup collides with the right-side controls, show the mark only below 360 px and keep the wordmark as visually-hidden text for screen readers.
- Tokens only (design-token checker clean). No new artwork; no redrawn mark.

## Tests (T1)
- Extend `e2e/new-logo-preview.spec.ts`: with `?newlogo=1` at 390 and 1440 — header has the mark, wordmark text is "AforAudience" with no separately coloured "A" element, no tagline inside the header, header height equal to the preview-OFF header height (±1 px); with preview OFF the header is unchanged (red "A" + tagline still there at 1440). Screenshot baselines of the header at 390 and 1440 for preview ON (justify in status file).
- tsc, eslint on touched files.

## Finish
Status file: pushed head, files changed, before/after specs. **Human check (Hitesh):** `https://qa.aforaudience.com/?newlogo=1` desktop + phone — lockup balance, mark readable, header not crowded.

## Not in this dispatch (follow-up, needs artwork)
A simplified small-size mark (no birds, thicker lines) for ≤ 48 px uses (favicon, app icon, Android splash) — needs a designer/AI-generated, trademark-checked artwork from Hitesh first.
