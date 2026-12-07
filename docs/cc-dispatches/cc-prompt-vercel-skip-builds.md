# CC dispatch: cut Vercel build minutes: skip preview builds that test nothing

> **New branch `chore/vercel-skip-builds` off `qa`** (`git fetch && git checkout -b chore/vercel-skip-builds origin/qa`). Small chunks, commit + push after each (AGENTS.md). 40-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Run NO Playwright/e2e** (Hitesh: no e2e without his OK). Don't open a PR. **Do not edit `.github/workflows/*`** (runner can't push them).

## Why (Hitesh, 7 Dec)
Vercel bill 31 Oct–6 Dec $48.66: Build CPU Minutes $6.05. Every push to every branch builds a preview, including docs-only pushes to `qa` and every small mid-task CC commit (the logo round 2 made 6 builds; only the last is ever looked at or tested).

## 1. Ignore script (commits 1–2)
`scripts/vercel-ignore-build.sh` (POSIX sh), wired as `"ignoreCommand": "sh scripts/vercel-ignore-build.sh"` in `vercel.json` (keep regions + crons as they are). Vercel's contract: **exit 0 = skip the build, exit 1 = build**. Decide from Vercel's env (`VERCEL_ENV`, `VERCEL_GIT_COMMIT_REF`, `VERCEL_GIT_COMMIT_MESSAGE`, `VERCEL_GIT_PREVIOUS_SHA`, `VERCEL_GIT_COMMIT_SHA`). Put the decision in a pure function the tests can call (e.g. a small `scripts/vercel-ignore-build.mjs` that the .sh runs with `node`, exporting `decide({env, ref, message, changedFiles})` → `"skip" | "build"` plus a reason it prints).
Rules, in order:
1. `VERCEL_ENV=production` or ref `main` → **build** (always).
2. Commit message contains `[wip]` and ref is not `qa`/`main` → **skip** (mid-task commit).
3. All changed files (from `git diff --name-only $VERCEL_GIT_PREVIOUS_SHA $VERCEL_GIT_COMMIT_SHA`) are under `docs/` or are `*.md` at any path → **skip** (any branch, `qa` included: docs change nothing on the site).
4. Anything else → **build**. If `VERCEL_GIT_PREVIOUS_SHA` is empty, the diff fails (shallow clone: try `git fetch --depth=50` once quietly), or anything is unexpected → **build** (never skip on doubt).
Note: test-only changes (`e2e/**`) must still **build**: e2e-preview needs the preview deployment of a PR head.

## 2. Unit self-test (commit 3, T1)
`scripts/vercel-ignore-build.test.ts` (tsx, same style as the other script tests): production/main build; `[wip]` on a feature branch skips, on qa builds; docs-only skips on qa and on a branch; docs + one `src/` file builds; `e2e/` only builds; empty previous SHA builds; diff error builds. Must fail before the module exists. Add it to the scripts list where the other self-tests are run **only if that list is outside `.github/workflows/`**; otherwise say in the status file which workflow line chat must add.

## 3. The `[wip]` convention (commit 4)
- `AGENTS.md`, Small-chunk rule: add one line: on a task branch, every commit except the **last one of the run** gets `[wip]` at the end of its subject; the final commit has no `[wip]` (so exactly one preview builds, and a PR head is never a `[wip]` commit; e2e-preview needs its deployment).
- `docs/testing-rules.md` / `docs/design.md`: one line each where deploy/CI is described.

## Finish
Status file: pushed head, the rules as built, test before/after, any workflow line chat must add. **Human check:** none. Expected saving: most branch builds (~4–5 USD/month at current pace).
