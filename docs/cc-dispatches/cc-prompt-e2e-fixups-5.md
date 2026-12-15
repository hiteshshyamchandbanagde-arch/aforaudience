# CC dispatch: e2e fix-ups 5 — #822 welcome mark still overlaps the heading

> **Work on the existing branch `fix/p2-bugs-d`** (checkout `origin/fix/p2-bugs-d`, head 92006c8). Small commits; every commit except the last ends with `[wip]`. 25-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Do not loosen, skip or delete any test (no waiting tricks that hide a real overlap).

E2E run **49407186865** on 92006c8 (after fixups-4 made the welcome mark `display:block`, no negative margins): `e2e/welcome-brand.spec.ts:26` **still fails** on desktop and mobile — "mark above the heading": mark bottom **334.9** vs heading top **324.3** (≈10px overlap, same as before the fix). On retry it once failed `toBeVisible` on the mark. So the overlap is **not** from the margins.

## 1. Find the real cause — measure, don't guess
Run the spec (or a throwaway Playwright script, not committed) against this branch's **Vercel preview** for 92006c8 (find the URL via `gh api repos/:owner/:repo/deployments?sha=<sha>` / statuses, as `e2e/ci-wait-for-deployment.mjs` does) with the same session route trick, and log for `[data-testid="new-logo-mark"][data-spot="welcome"]`, its wrapper `div`, and `welcome-step1-heading`: boundingBox, `getComputedStyle` (display, position, height, transform, animation-name, overflow, flex-shrink, min-height), and `document.getAnimations()` on the card. Likely suspects: an entrance animation/transform on the mark or card (box measured mid-animation, also explains the visibility flake), the wrapper div shrinking in a flex column (flex-shrink + overflow/max-height on the card), a global CSS rule on `img`/`[data-spot]`, or the image's intrinsic size before load.

## 2. Fix the product, not the test
Make the mark sit fully above the heading at rest, on 390 and 1440 (e.g. stop the wrapper shrinking: `flexShrink: 0`; or no transform-based entrance for the welcome spots; or reserve the height). Design tokens only. If the root cause is an animation that the card is *meant* to have, keep the animation but make its end state and its start state not overlap the heading; report what you found in the status file. Add/extend a self-test in `scripts/welcome-brand.test.ts` that pins the fix (fails on 92006c8, passes after). Run `npx tsc --noEmit` + `node scripts/check-design-tokens.js`, and re-run the measurement script against the new preview if time allows.

## 3. Onboarding screenshot
`e2e/signup-auto-signin.spec.ts:87` `signup-onboarding-all-set-1440` (440×226 → 440×238) and its 390 twin still differ because the "All set" sheet now shows the mark. If your fix changes that sheet, leave the baseline for the next e2e run and say so; if it does not, update both from run 49407186865's `playwright-report` **after looking at expected/actual/diff** (only the added mark may differ), with a one-line justification each.

Ignore qa-wide `dashboard-i18n-artist:197` (→ #823) and `newlogo-icons:20` (→ #816).
