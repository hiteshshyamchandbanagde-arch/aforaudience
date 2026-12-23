# CC dispatch: 23 Dec evening, B5 FIX-1 - guest request that can never be cleared

> Work on the EXISTING branch **`feat/needs-action-1223`**. **20-min limit, small.** No migration, no workflow edits, no CI e2e. The LAST commit has no `[wip]`.

0. Rebase on `origin/fix/e2e-baselines-1223` if it is not in `origin/qa` yet, otherwise on `origin/qa` (this branch needs the re-recorded baselines to go green).
1. **Bug.** `audienceSources` in `src/app/api/needs-action/route.ts` selects every PENDING CompanionTag. Since B3 (#860) a guest request exists only while the host's booking is CONFIRMED: `/api/companions/mine` hides the others and `/respond` refuses them. So a PENDING tag on a REFUNDED, CANCELLED or unpaid booking would stay in "Needs your action" and the badge for ever, and its button opens a page where it is not shown. Select only tags whose booking is CONFIRMED (same rule as `pending-count`), and not already checked in by the buyer (accepting is refused then).
2. Regression test in `scripts/needs-action.test.ts` (or a wiring test): fails before, passes after. Prefer putting the rule where a pure test can reach it over a source-text check.
3. Check the other item kinds for the same problem: an item whose button leads to a page where the action is refused or missing. Fix only clear cases, list the rest.

Checks: tsc, all `scripts/*.test.ts`, `node scripts/check-design-tokens.js` and `node scripts/design-token-ratchet.js` (BASE_REF=origin/qa).
Status file: head; before/after; what item 3 found.
