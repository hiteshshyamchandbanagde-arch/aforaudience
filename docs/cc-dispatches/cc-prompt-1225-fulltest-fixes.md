# CC dispatch: two findings of the full test (one app line, one outdated test)

> New branch **`fix/fulltest-1225`** off current `origin/qa`. **30-min limit, small steps.** No PR, no merge, no migration, no edits under .github/workflows/. docs/testing-rules.md applies. `[wip]` on all but the LAST commit.

Full test 51720891404 on qa 66d137cc: 1359 passed, 4 failed = 2 tests at both sizes.

1. **App, `colour-rules.spec.ts:81` (GEN-2609-118):** `RefundPolicyLink` is drawn in `--afa-fill-solid` (orange). At checkout only the Pay button may be orange. Use the same token as other text links ("See fee breakdown": `--afa-selected`). Do not touch the test. Check its contrast on every surface where the link appears (>= 4.5). Existing pictures that show the link will change by that colour only: look at each, renew them, list them.
2. **Test, `pay-at-entry.spec.ts:33` (D1):** outdated since batch 3. It moves the show to "started 1 hour ago" and expects "Reserved 3", but unpaid pay-at-door seats are released 30 minutes before the start (owner's rule), so "No-show 3" is right. Correct the story, keep every other assertion:
   - Before check-in, set the show to TODAY (India time) with the start far enough ahead that nothing is due for release yet (start minus 30 min in the future; near midnight India time choose so that the day stays today, or fail with a clear message). Then "Reserved 3", collect ₹600, "Attended 2", contrast and picture steps as they are.
   - Then move the start to one hour ago: the second guest, still unpaid, reads "No-show 1" and "Reserved 0" by itself. Keep a click on the row's No-show button for a booking it still applies to (e.g. a free or already paid one made by the test), so the button stays covered.
   - Any other spec that relies on an unpaid door seat being held after the start: find and list, correct the same way.

Run live from your checkout against QA only what you touched, one file at a time, both sizes, retries 0, only rows your spec made; `pay-at-entry.spec.ts` twice.
Before the last commit: tsc, ALL self-tests, design-token checker and ratchet.
Status file (up to 25 lines): head; per item change; renewed pictures; runs; anything not run.
