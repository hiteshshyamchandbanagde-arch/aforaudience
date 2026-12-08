# CC dispatch: GEN-2609-002 register-fit:73 mobile-chrome (Rule 4)

> **New branch `fix/register-fit-73` off `origin/qa`.** No PR (chat opens it as draft). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`: no loosening, no raised thresholds/timeouts, no skip/only.

## Failure
`e2e/register-fit.spec.ts:73` [GEN-2609-002] **mobile-chrome**, "Register fits a 1440x864 window (phone layout unchanged at 390)…": `toHaveScreenshot` on `main input[name="fullName"]` → `ancestor::div[contains(@style,'border-radius')][1]`: **expected 358×855, received 358×831** (24 px shorter), failed on retry too.
- Failed: #804 full run 48008992510 (head `279f518`, 8 Dec). Flaky (passed on retry): nightly 47864023948 (7 Dec). #802 fixed a different race in this spec on 7 Dec (:54).
- #804 only adds `<NewLogoMark spot="register" />` (renders nothing with the preview switch off) to `RegisterForm.tsx` — check it really renders nothing (no wrapper element / whitespace) with the switch off; if it does, that's the cause.

## Find the cause
24 px ≈ one line/field row: an async element in the card that sometimes hasn't rendered at screenshot time (username suggestion, password hint, error slot, Google button, EnvBadge, locale switcher), or a font/line-height race. Reproduce with `--repeat-each=5 --retries=0` on mobile-chrome against `https://qa.aforaudience.com` and against the #804 preview (`aforaudience-git-feat-new-logo-preview-…` via the deployments API, or the Vercel URL in run 48008992510's log).

## Fix
Deterministic: wait for the element that changes the height (a stable `data-` hook or the specific text) before the screenshot, or fix the app if the layout genuinely jumps. If the 831 px card is the correct current layout, update the baseline with the reason. Not allowed: raising `maxDiffPixelRatio`, masks that hide the difference, `fixme` unless you can't make it reliable (then `test.fixme` + Feedback BUG ticket via `CodeCounter`).

## Finish
`--repeat-each=5` green on mobile-chrome; chromium-desktop 1×. Status file: pushed head, cause, fix, before/after. Human check: none unless app code changed.
