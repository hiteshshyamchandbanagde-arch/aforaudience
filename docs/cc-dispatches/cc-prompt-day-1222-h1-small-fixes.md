# CC dispatch: 22 Dec (day) — H1 small fixes (BUG-2612-041 · un-quarantine BUG-2612-055/056/057)

> **Normal rules.** Create branch **`fix/h1-small-1222`** off current `origin/qa`. One commit per ticket; last commit no `[wip]`, others `[wip]`; push after each. **45-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits, no migrations, no QA data changes. No CI e2e runs** (chat opens the PR). T1/T2: fix causes, never loosen; no new fixme/skip.

## BUG-2612-041 — /verify-phone right after a fresh verify says "already verified. Nothing to do here"
When the phone is verified, /verify-phone always shows **"Your phone +91 ••••• 11811 is verified ✓"** (masked) + a Continue button (back to where the user came from, else Profile) — never "already verified. Nothing to do here". Spec 390.

## BUG-2612-055 / 056 / 057 — fix the three quarantined flaky tests and remove `test.fixme`
Each was flaky in a nightly (passed on retry) and is now `test.fixme` with a `QUARANTINED 21 Dec` comment:
- `e2e/offline-tickets.spec.ts:278` (BUG-2612-055) — saved tickets on the offline page; note another test in the SAME file was flaky in the 22 Dec final run too — look at shared setup (SW install/activation wait, cache warm-up, `context.setOffline` timing) for the whole file.
- `e2e/top-bar-city-label.mobile.spec.ts:36` (BUG-2612-056) — 390 screenshot diff on retry: stabilise (wait for fonts/city label settle, mask volatile parts the way other specs do, disable animations) — do not raise thresholds.
- `e2e/events-count-copy.spec.ts:66` (BUG-2612-057) — `browserContext.close: Test ended` → a context closed while a request/route was still pending; await/unroute properly.
Find each root cause, fix (test-side race fixes are fine and expected here), remove the fixme + comment. Prove stability: run each fixed spec locally against the qa preview `https://aforaudience-git-qa-hitesh-shyamchand-bangade-s-projects.vercel.app` (or the current qa deployment URL from the GitHub deployments API) with `--repeat-each=10` on its project — read-only specs only; if a spec writes QA data, repeat 3× max. Report pass counts.

Status file: head; per ticket cause + fix + repeat results.
