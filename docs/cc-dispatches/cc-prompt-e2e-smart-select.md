# CC dispatch: smart e2e selection (risk tiers)

> **New branch `ci/e2e-smart-select` off `origin/qa`.** Small chunks, commit + push after each (AGENTS.md). 60-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Run NO Playwright/e2e at all in this dispatch** (Hitesh, 6 Dec: no e2e without his OK) — unit tests, tsc, eslint only. Don't open a PR; chat opens it as a draft.

Decided by Hitesh, 6 Dec 2026: e2e-preview runs tests in proportion to the PR's risk instead of the full ~750 every time. Tier 0/1 run automatically; Tier 2 (full) waits for Hitesh's OK. Nightly on `qa` stays full (the backstop), and every `qa`→`main` release gets a full run.

## 1. `e2e/impact-map.json` (commit 1)
- `tier0`: globs that need no e2e: `docs/**`, `**/*.md`, `e2e/**/*.md`, `scripts/**/*.test.ts`, `.github/ISSUE_TEMPLATE/**`.
- `tier2`: globs that always mean full: `prisma/**`, `src/proxy.ts`, `src/middleware*`, `src/lib/**`, `src/app/api/**`, `src/app/layout.tsx`, `src/app/globals.css`, `src/components/**` used by more than one area, `**/checkout/**`, anything matching booking|payment|razorpay|wallet|wave|auth|otp|session|seat, `package.json`, `package-lock.json`, `next.config.*`, `playwright.config.ts`, `e2e/helpers/**`, `e2e/fixtures/**`, `e2e/global-*.ts`, `.github/workflows/**`, `scripts/e2e-select.*`, `e2e/impact-map.json`. Tighten/extend after reading the code, and say what you changed in the status file.
- `areas`: one entry per route group (public events/venues/home, organiser dashboard, venue dashboard, artist dashboard, admin, tickets/my-tickets, profile/account, i18n per area): `{ "name", "paths": [globs], "specs": [e2e spec globs] }`. Build it from `src/app/**` and the existing spec names (`e2e/*.spec.ts`). Locale/dictionary files map to the area whose strings they hold; if a locale file is shared across areas → tier 2.
- `smoke`: ~10 existing tests (spec file + title grep) covering: home loads, events list, event detail, login (persona), free-ticket reserve, my tickets, organiser dashboard, venue dashboard, artist dashboard, admin settings render. Reuse existing tests; don't write new ones.

## 2. `scripts/e2e-select.mjs` (commit 2)
Input: changed files = `git diff --name-only origin/qa...HEAD` (three-dot, so a `qa` merge into the branch adds nothing). Output (stdout JSON + `$GITHUB_OUTPUT`): `tier` (0|1|2), `specs` (list for tier 1: matched areas' specs + smoke), `reason` (one line per file: which rule matched).
Rules, in order: any file matches `tier2` → 2. **Any file matched by nothing → 2 (fail safe).** All files `tier0` → 0. Else 1. Label overrides on the PR: `e2e:full` → 2; `e2e:skip` → 0 only if the label was added by `hiteshshyamchandbanagde-arch` (check via the issue events API), else ignore it and say so.

## 3. `scripts/e2e-select.test.ts` (commit 3), added to the existing unit CI the way other `scripts/*.test.ts` are
Cases: docs-only → 0; one organiser-dashboard page → 1 with organiser specs + smoke; locale string for one area → 1; `prisma/schema.prisma` → 2; `src/lib/x.ts` → 2; unknown path (e.g. `foo/bar.txt`) → 2; tier1 + tier2 mix → 2; workflow file → 2; `e2e:skip` by someone else → ignored. Map integrity: every spec glob in the map matches ≥1 existing file; every smoke test exists. Must fail before the script exists.
Also run the selector against the three open PRs (`fix/pay-at-entry-copy` #795, `fix/partner-screens-clarity` #796, `fix/paid-off-safety` #797) and put each tier + reason in the status file (don't change those branches).

## 4. `.github/workflows/e2e-preview.yml` (commit 4)
- Add `labeled` to `pull_request.types` (for `e2e:full` / `e2e:approved` / `e2e:skip`).
- New step after checkout (fetch `qa` so the diff works): run the selector; write tier + reason to the job summary and as a `::notice::`.
- Tier 0: skip the shard steps; job succeeds with notice "Tier 0: no e2e needed — <reason>".
- Tier 1: one step `npx playwright test <specs>` (plus the smoke greps); same env as the shards; summary annotation must still work (adapt `e2e/ci-summary.mjs` if it assumes 6 shards).
- Tier 2: run the 6 shards **only if** the PR has label `e2e:approved` (added by Hitesh or by chat after Hitesh says yes); otherwise fail fast with `::error::Tier 2: full e2e needs Hitesh's OK — add label e2e:approved` so nothing merges untested.
- Keep the existing `target` job, shared concurrency queue and nightly `e2e.yml` untouched.

## 5. Docs (commit 5)
`docs/testing-rules.md` T2/T3: "e2e every PR" → "e2e matched to the PR's tier (Tier 0 none, Tier 1 the touched area + smoke, Tier 2 full with Hitesh's OK via `e2e:approved`); unknown files → full; nightly on `qa` and every `qa`→`main` release run full." Add a line: if the nightly fails on something a Tier 1/0 PR let through, widen that area's mapping in the same fix PR.

## Finish
Status file: done items, pushed head, tests added + before/after, the three PRs' tiers. Human checks for Hitesh: none (CI-only change); first live use is the first PR after merge.
