# CC dispatch: e2e fix-ups 4 — #822 welcome brand (BUG-2612-002)

> **Work on the existing branch `fix/p2-bugs-d`** (checkout `origin/fix/p2-bugs-d`, head 085543b). Small commits; every commit except the last ends with `[wip]`. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Do not loosen or delete any test.

E2E run **49381574529** on #822: 795 passed, 8 failed. Two are this branch's; the rest are qa-wide (`dashboard-i18n-artist:197` de → PR #823; `newlogo-icons:20` → PR #816) — leave those.

## Part 1 — real layout bug (fix first)
`e2e/welcome-brand.spec.ts:26` "welcome cards carry the logo mark and red-A wordmark" fails on desktop and mobile: **"mark above the heading"** — the mark's bottom (334.4) is ~11px below the heading's top (323.5), so the `NewLogoMark` overlaps the heading on the welcome card. Fix the welcome-card layout in `src/components/WelcomeSequence.tsx` (or the component this branch added) so the mark sits fully above the heading with token spacing (e.g. block layout + `--afa-space-*` gap; no negative margins / absolute positioning that overlaps). Design tokens only. Don't change the test's geometry assert. Run `npx tsc --noEmit` + `node scripts/check-design-tokens.js`.

## Part 2 — onboarding screenshot (intended change)
`e2e/signup-auto-signin.spec.ts:87` screenshot `signup-onboarding-all-set-1440` (and its 390 twin if it failed) differs: 440×226 → 440×238, because the "All set" welcome sheet now shows the brand mark/wordmark (BUG-2612-002). Because Part 1 changes this layout, do **not** take the actual from run 49381574529; leave the baseline for the next e2e run and say so in the status file (chat will dispatch the baseline update after that run, after looking at the image).
