# CC dispatch: #811 header lockup — 2 screenshot baselines fail on the preview (Rule 4: failed twice)

> **Continue on `feat/header-lockup`**: `git fetch && git checkout feat/header-lockup && git reset --hard origin/feat/header-lockup && git rebase origin/qa` (qa now has #810 intro), force-push with lease. Small chunks, `[wip]` on all but last. 25-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only `e2e/new-logo-preview.spec.ts`.

## Facts (full e2e run 48973120562 attempt 2, head ecf8522): 784 passed / 2 failed
Only `new-logo-preview.spec.ts:215 "ON: header lockup screenshot"` fails: `header-lockup-390.png` (131-137 px, 3%) and `header-lockup-1440.png` (971 px, 8%), same diff on retry → not flaky. Every functional header assertion (red A, mark size, height, no tagline, OFF unchanged) passed.

## Do
1. Check real data first: run the spec against the branch preview, download/inspect the actual vs expected images (`test-results/`), and write in the status file **what** differs (font hinting/antialiasing, mark position, chip, a real layout change?).
2. If the header itself is right (red A, 2.1em mark, no tagline) and the diff is rendering/baseline drift (baselines were made before the red-A rebuild or on a different render), regenerate ONLY those 2 baselines against the preview (`--update-snapshots` scoped to that test) and justify.
3. If it is a real layout bug, fix the component instead and keep the baselines.
4. Add/keep `maxDiffPixelRatio` unchanged — no loosening.

## Finish
Status file: cause, fix or baseline update + reason, before/after for the 2 tests, pushed head.
