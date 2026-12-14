# CC dispatch: e2e fix-ups 3 — #816 phone baselines after the compact lockup

> **Work on the existing branch `feat/newlogo-default`** (checkout `origin/feat/newlogo-default`, head 465fb56). Small commits; every commit except the last ends with `[wip]`. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Do not loosen or delete any test.

E2E run **49344997259** on 465fb56: 796 passed, 12 failed, 2 flaky. The real bug is gone (`top-bar-city-label.mobile.spec.ts:36` now fails only on its screenshot, no longer on the ≥ 80px width assert). What is left are the **phone (mobile-chrome, 390) screenshots** you deliberately left for this run, all caused by the new compact phone lockup:
`city-picker-focus:33`, `city-picker-loading:57`, `homepage-hindi:110`, `launch-waves-ui:287` + `:341`, `location-chip-accounts:56`, `offline-tickets:249`, `top-bar-city-label.mobile:36`, `use-my-location:118` + `:161`.

1. Download that run's `playwright-report` (and `playwright-test-results` if useful), find each failing mobile-chrome `*-actual.png`, **look at expected / actual / diff for every one**. Update the baseline only if the only change is the top-bar logo/lockup (1px height changes from the lockup are fine). Anything else: stop and report.
2. `new-logo-preview.spec.ts:342` "ON: header lockup screenshot" (chromium-desktop, 923 px) — check whether it failed on both tries or was flaky. If it consistently differs because of this branch's header change, update it the same way after looking; if not, report.
3. Ignore `dashboard-i18n-artist:197` (de — fixed by PR #823) and the flaky `language-rollout:151` (ta).
Justify each updated baseline in the status file (one line each).
