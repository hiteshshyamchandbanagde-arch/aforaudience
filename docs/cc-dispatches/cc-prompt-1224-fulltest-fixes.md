# CC dispatch: 24 Dec - eleven outdated tests of the full test (run 51529529182)

> New branch **`fix/tests-1224`** off current `origin/qa`. **60-min limit. TEST FILES ONLY**: no change under src/, prisma/ or .github/. If a test turns out to show a real app bug, do not hide it: leave it red and report it. Commit and push per item (`[wip]` on all but the LAST commit). No PR, no merge. docs/testing-rules.md applies: every changed expectation gets a one-line reason naming the decision behind it; nothing is loosened, no threshold raised, no skip.
> Browser tests: only the files named here, one file at a time, against QA.

Full test on qa 7dbf7206: 1222 passed, 11 failed, 1 flaky. Chat read them all:

1. `plus-one-audience-only.spec.ts` (both sizes): `[data-afa-save-event]` on a DRAFT is now "Save & Publish" and publishes (B6 item 1, `src/lib/edit-save-publish.ts`), so a draft without a venue stays on the edit page. Both saves must use "Save as Draft". Check the other specs that click `[data-afa-save-event]` for the same wrong idea.
2. `event-cancel.spec.ts` (both sizes): the Cancel event dialog says "1 booking, 2 seats will be cancelled" since B9-11. Assert that exact text. Check later lines of the test for the same old wording.
3. `confirm-dialog.spec.ts` (both sizes): the fee line is "AforAudience fee ₹20, not refundable" since B6 item 7. Update the text, the header comment and the `cancel-sheet` pictures, after LOOKING at old and new: only the fee name may differ.
4. Pictures at 1440 only: `money-axis.spec.ts` (133 px), `chart-tooltip.spec.ts` (207 px), `launch-waves-polish.spec.ts` (artist card 31 px, comp options 142 px), `launch-waves-states.spec.ts` (paid slots note: 36 px high expected, 37 received). Look at expected, actual and diff for each. If the content is the same and only the sub-pixel position moved, use the existing `expectIsolatedShot` helper (as FIX-4 did for Needs your action) and re-record at both sizes, with the same proof (extra rows above give the same picture). Any real difference: say what it is and which change made it, and do not re-record it unless it was decided.
5. Flaky: `razorpay-oauth-payments.spec.ts:57` "[R2] flag OFF": it does not set the RAZORPAY_CONNECT flag, which is ON in QA, so the "Coming soon" line disappears once the flags load. Mock the flag OFF, as the flag-ON tests mock it ON.

Then run every changed spec file TWICE, both sizes, retries 0. Both rounds must be green.
Before the last commit: tsc, all self-tests, design-token checker and ratchet.
Status file: head; per item the cause, the change and what you saw in the pictures; round 1 and round 2 counts per file; anything not run.
