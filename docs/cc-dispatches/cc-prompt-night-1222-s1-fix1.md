# CC dispatch: 22 Dec night — S1 FIX-1 (PR #855 short run: 3 tests red on desktop + mobile)

> Continue on branch **`fix/s1-small-fixes-1222`** (PR #855). Small commits, last no `[wip]`, push after each. **45-min limit.** No workflow edits. No QA data changes. No CI e2e runs. No skip/only, no loosening asserts (docs/testing-rules.md). Locally run only the 3 specs below.

Tier 1 run 51139468284 failed (same 3 tests, desktop + mobile):
1. `e2e/application-closed.spec.ts:105` [BUG-2610-022] Hrithik My Applications order — "upcoming (soonest first), then past (most recent first)" toEqual mismatch. QA data changed tonight: the organiser **cancelled** event "Read My Room - HAHAHA !!!" (cmxx4k2dv000002nqee72p9nz) and Hrithik's application there became REJECTED. Decide: is this a **product** ordering bug for cancelled events/rejected apps (fix product + keep assert) or a **data-dependence** in the spec (compute the expected order from the same data the page uses, or use spec-owned fixtures)? Prefer making the spec data-independent unless the product order is actually wrong. Explain in the status file.
2. `e2e/dashboard-i18n-venue.spec.ts:319` [GEN-2610-007] venue owner Bookings in hi — `h1[data-afa-page-title]` screenshot `…-hi-{390,1440}.png` differs. 
3. `e2e/dashboard-page-title.spec.ts:121` [BUG-2610-028] Edit Your Profile Change Photo button screenshot `venue-change-photo-{390,1440}.png` differs.
For 2 and 3: confirm the visual change is the **intended** S1 change (Account settings heading / Public profile sub-heading / booking copy) and not a regression (e.g. Change Photo must still be an outline secondary button; Hindi h1 must still be fully Hindi). If intended → regenerate only those baselines (same way earlier baselines were regenerated, Linux/CI-matching). If a regression → fix the product.

Finish: status file with root cause per test, files, local results of the 3 specs.
