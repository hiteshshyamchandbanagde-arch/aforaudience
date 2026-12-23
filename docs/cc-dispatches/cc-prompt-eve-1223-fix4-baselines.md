# CC dispatch: 23 Dec evening, FIX-4 - two screenshot specs after the whole-pixel snap

> Branch **`fix/e2e-baselines-1223`** off current `origin/qa`. **20-min limit, small.** Test files only: no app code, no migration, no workflow edits. The LAST commit has no `[wip]`.

PR #860 was merged with Hitesh's OK while 4 screenshot checks were red (E2E preview run 51347216806): `e2e/application-closed.spec.ts` and `e2e/unfinished-checkout.spec.ts`, each at 390 and 1440. Suspected cause: `snapToWholePixel` (FIX-3) shoots on a whole pixel, but these baselines were recorded at a fractional position.

1. Download that run's report artifact and LOOK at expected / actual / diff for all 4. Describe each one in the status file.
2. **If any image shows a real change (text, colour, spacing, missing or extra item): stop, change nothing, report it.**
3. Only if all 4 show identical content moved by less than a pixel: replace those 4 baseline PNGs with the actual images from the run (or re-record them the same way CI does). No other baseline. No maxDiffPixelRatio change, no skip.
4. Check `e2e/ticket-actions.spec.ts` passes unchanged with the snap (it did in that run).
5. While there: the flaky mobile click in `e2e/saved-events.spec.ts:58` ("See all events" is detached while clicking). Fix only if it is a small wait on a stable state; otherwise leave it and say so.

Verify against the QA deployment (it now has #860): run only the touched specs, twice.
Status file: head, what each diff showed, results.
