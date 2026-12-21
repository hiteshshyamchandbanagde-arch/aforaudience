# CC dispatch: NIGHT 21 Dec — G0 test setup (GEN-2612-011 wait gate + quarantine 3 flaky tests)

> **Night-run exception (Hitesh 21 Dec, TONIGHT ONLY).** All of tonight's groups go on ONE integration branch **`night/2026-12-21`**. This dispatch CREATES it off `origin/qa` (if it already exists on origin, check it out and rebase on `origin/qa` instead). Small commits; every commit except the last ends `[wip]`; push after every commit. **35-min limit**; if not done, push a finished part and say what is left. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`** (chat wires the workflow after this run). **No DB migrations / schema changes. No QA data changes. No e2e runs** (chat runs the short run on the PR preview). Unit self-tests + `npx tsc --noEmit` + `npm run build` must be green before the last push.

## 1. GEN-2612-011 — nightly waits for daily development runs (logic only)
Context: `.github/workflows/e2e.yml` nightly (cron) shares the `e2e-qa-shared-fixtures` queue with PR runs; GitHub keeps only the NEWEST pending run per group, so a nightly queued behind the night's PR runs can be silently cancelled. Fix (Hitesh 21 Dec, standing): the nightly's `gate` job (outside the queue) waits while daily development is running, then releases the e2e job.

Build `scripts/ci-wait-dev-runs.mjs` (plain Node 20 ESM, no new deps):
- Pure, exported decision function `decideDevWait({ runs, startedAtMs, nowMs, capMs })` → `{ action: 'wait' | 'go' | 'timeout', busy: string[] }`. `runs` = array of `{ workflowFile, status, id, name }`. Busy = runs of **`cc-autopilot.yml`** or **`e2e-preview.yml`** with status `queued`, `in_progress`, `waiting`, `requested` or `pending`. No busy runs → `go`. Busy and `nowMs - startedAtMs >= capMs` → `timeout`. Else `wait`.
- CLI (when run directly): env `GH_TOKEN`, `GITHUB_REPOSITORY`; flags `--interval-sec` (default 300), `--cap-min` (default 300). Each poll: GitHub REST `GET /repos/{repo}/actions/workflows/{file}/runs?status=<s>&per_page=20` for both files and each busy status (use `fetch` with the token; or `gh api` if present). **Any API error counts as "not busy"** for that query (log a `::warning::`), so a broken API never blocks the nightly forever. Log one line per poll (`waiting: cc-autopilot #id in_progress ...`). On `go` exit 0 with `::notice::dev runs idle - nightly released after Nm`. On `timeout` exit 0 with `::warning::waited Nm (cap) - running nightly anyway; still busy: ...`. Never exit non-zero on API trouble.
- Self-test `scripts/ci-wait-dev-runs.test.mjs` (same style/runner as the existing `scripts/*.test.mjs`, e.g. `ci-wait-for-deployment.test.mjs`; confirm it is picked up by the existing self-test glob in CI and say so in the status file): no runs → go; completed runs only → go; cc-autopilot in_progress → wait; e2e-preview queued → wait; busy at cap → timeout; busy just under cap → wait; other workflow (e.g. design-tokens.yml) in_progress → go; API-error path → not busy (test via an injectable fetcher).
- Write in the status file the exact e2e.yml change chat should make (do NOT make it): crons `37 19 * * *` (01:07 IST primary) + `41 22 * * *` (04:11 IST backup); in `gate`: `timeout-minutes: 320`, a checkout step, then after the existing "already tested?" step (only when `run=true` and event is `schedule`) run `node scripts/ci-wait-dev-runs.mjs --interval-sec 300 --cap-min 300` with `GH_TOKEN: ${{ github.token }}`.

## 2. Quarantine three flaky tests (night-run rule 7; Testing Rule 4)
Flaky in the last 7 nightlies (passed only on retry). Mark each with `test.fixme` (NOT skip/delete) and a one-line comment `// QUARANTINED 21 Dec: BUG-2612-0xx flaky in nightly <sha>, fix then remove fixme`:
- `e2e/offline-tickets.spec.ts:278` — "[BUG-2610-001] offline, Show my saved tickets on the offline page …" → **BUG-2612-055** (nightly 2584071)
- `e2e/top-bar-city-label.mobile.spec.ts:36` — "[GEN-2610-005] 390: the longest city label does not squeeze the top-bar search box" → **BUG-2612-056** (2584071, screenshot diff)
- `e2e/events-count-copy.spec.ts:66` — "[events-copy-A] 0 results: no 'Showing 0 events' line …" → **BUG-2612-057** (487989b, browserContext.close)
Feedback tickets already exist (chat created them). One commit for all three.

## Commit plan
1. `test(e2e): quarantine 3 flaky nightly tests (BUG-2612-055/056/057) [wip]`
2. `feat(ci): decideDevWait + CLI for nightly wait gate (GEN-2612-011) [wip]`
3. `test(ci): self-tests for ci-wait-dev-runs (GEN-2612-011)` ← last, no `[wip]`

## Finish
Status file: `RESULT: PUSHED night/2026-12-21 <sha>`; self-test results (new test count; show the new test file FAILS on origin/qa simply because the module is missing); tsc/build; the exact e2e.yml snippet for chat; **What this touches:** files, risks (none to app runtime). No Human check for this group.
