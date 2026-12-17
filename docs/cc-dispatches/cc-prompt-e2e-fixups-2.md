# CC dispatch: e2e fix-ups 2 — #816 new logo default: phone city label + header screenshots

> **Work on the existing branch `feat/newlogo-default`** (checkout `origin/feat/newlogo-default`). Small commits; every commit except the last ends with `[wip]`. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Do not loosen or delete any test.

E2E run 49295072148 on #816: 787 passed, 15 failed.

## Part 1 — real layout bug (fix first)
`e2e/top-bar-city-label.mobile.spec.ts:36` "390: the longest city label does not squeeze the top-bar search box": city label measures **52px, needs ≥ 80px**. The new default logo is wider than the old one at 390px. Fix the header so at ≤ 400px the logo takes less room (e.g. mark-only or a smaller lockup on phones — follow `docs/design.md` and the brand rules), without changing desktop. Use design tokens only. Run that spec against the preview if you can; at least reason it through and run `npx tsc --noEmit` + `node scripts/check-design-tokens.js`.

## Part 2 — header screenshots (intended change from the new logo)
These failed as screenshot diffs caused by the new logo in the top bar/nav: `city-picker-focus.spec.ts:33`, `city-picker-loading.spec.ts:57`, `offline-tickets.spec.ts:249`, `launch-waves-ui.spec.ts:287` and `:341`, `use-my-location.spec.ts:118` and `:161`, `location-chip-accounts.spec.ts:56`, `marathi-locale.spec.ts:79`, `homepage-hindi.spec.ts:110`. Read each failure in the run log first: only a **screenshot diff whose only change is the logo/header** may be updated. Any assertion failure (not a screenshot) is a real bug — fix or report it. Because Part 1 changes the phone header, do **not** reuse run 49295072148's actual images for phone (390/mobile-chrome) snapshots; leave those for the next e2e run and list them in the status file. Desktop (1440/chromium-desktop) snapshots whose only change is the logo: update from that run's `playwright-test-results` artifact after looking at each PNG. Justify each updated snapshot in the status file.

Note: `dashboard-i18n-artist.spec.ts:197` (de) is a qa-wide failure fixed separately (fixups-1 Part 3) — leave it.
