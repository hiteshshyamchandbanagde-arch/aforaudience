# CC dispatch: 24 Dec, full test on qa (run 51484292434) - five failing tests

> New branch **`fix/nightly-1224`** off current `origin/qa`. **30-min limit.** Test files only, unless item 3 turns out to be a real bug: then stop and report it, do not fix it here. No PR, no merge, no migration, no workflow edits. Commits end `[wip]` except the LAST one. docs/testing-rules.md applies: no skip, no loosening.
> These specs write QA data: run them only while no E2E run is in progress. If one is, wait for it or leave the live run to chat and say so.

1. `e2e/pay-at-entry.spec.ts:33` and `e2e/pay-at-entry-picker.spec.ts:72` (both viewports): they look for "₹300 · pay {organiser} at entry (cash/UPI)". #844 changed the page on purpose to `headline` "₹{price} · Pay at entry" plus a line "Pay {organiser} at the venue (cash/UPI)" (`src/lib/pay-at-entry-copy.ts`). Confirm that, then assert BOTH current lines, organiser name included, and every later step of the test, which has not run since. If the unused `priceLine` key has no reader left, say so; do not delete it here.
2. `e2e/artist-online-pay.spec.ts:75` and `:83` ("flag OFF", both viewports): QA has RAZORPAY_CONNECT ON, and Hrithik has a real online payment. Cover both states: read the flag state the way the other flag specs do, assert the OFF contract when OFF and the ON contract when ON (status shape; signed-in artist; nothing already paid offers Pay online). The OFF rules must stay covered somewhere that always runs, e.g. a self-test.
3. `e2e/launch-waves-states.spec.ts:102` (chromium-desktop only, twice; no failure reported on mobile): after tapping Apply on the venue card the friendly "Applications to join..." line never shows. Find the cause, do not guess: is the phone-verification step shown first (`partnerPhoneOk`, 22 Dec), does Atul's state differ between runs, or is the message really missing? Real bug = stop and report.

Status file: head; cause and proof per item; before/after; what was not run live.
