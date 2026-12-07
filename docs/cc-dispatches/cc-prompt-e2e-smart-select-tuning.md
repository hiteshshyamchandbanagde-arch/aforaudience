# CC dispatch: #801 smart e2e selector, tuning round (Hitesh OK, 7 Dec)

> **Continue on `ci/e2e-smart-select`** (`git fetch && git checkout ci/e2e-smart-select && git reset --hard origin/ci/e2e-smart-select && git merge --no-edit origin/qa`; push the merge first). PR #801 stays **draft** (pushes to a draft run no e2e). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]` (AGENTS.md). 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Run NO Playwright/e2e.** **Do not edit `.github/workflows/*`** (chat wires the workflow from `docs/e2e-smart-select-workflow.md` after Hitesh's review).

## Why
Run on the open PRs, the selector puts almost every UI PR in Tier 2 (full suite), so it saves little. Causes found 6 Dec:
1. `src/lib/i18n/**` dictionaries sit under the `src/lib/**` tier2 glob: any copy change → Tier 2.
2. `tier2Keywords` are checked against every changed file, including specs and docs: a changed spec mentioning e.g. "payment" → Tier 2 (#797 is a false positive this way).

## Changes
1. **Dictionaries** (commit 1): `src/lib/i18n/**` dictionary/locale files → **Tier 1** with the smoke set plus every spec that asserts visible copy of a touched key, if the map can say which; otherwise smoke + the areas of the other changed files. Keep `src/lib/i18n/` **code** (loaders, helpers, `*.ts` that isn't a dictionary) Tier 2. Comment the reasoning in the map; the nightly full run is the backstop.
2. **Keywords only on `src/`** (commit 2): apply `tier2Keywords` only to paths under `src/` (and `prisma/`), never to `e2e/**`, `docs/**`, `scripts/**`. A PR that changes only specs → Tier 1 (those specs + smoke).
3. **Re-check on the real PRs** (commit 3): extend `scripts/e2e-select.test.ts` with cases for (1) and (2), and add a table to `docs/e2e-smart-select-workflow.md`: for each recent PR (#795, #796, #797, #799, #800, #802, #803, the logo branch `feat/new-logo-preview` vs `qa`) the old tier, the new tier and the reason line. Use `git diff --name-only` against the right base; no API needed.
4. Fail-safe stays: an unmatched file → Tier 2; Tier 2 still needs the `e2e:approved` label.

## Finish
Self-tests pass (`npx tsx scripts/e2e-select.test.ts`), tsc, eslint on touched files. Status file: pushed head, the before/after table, anything still Tier 2 that looks wrong. **Human check:** none.
