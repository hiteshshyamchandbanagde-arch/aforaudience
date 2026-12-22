# CC dispatch: 22 Dec (day) — H4 BUG-2612-018 part B: partner apply needs a VERIFIED phone

> Existing branch **`fix/bug-2612-018-add-phone-b`** (head 9ea2568, built 20 Dec, paused; no PR). Check it out from origin and rebase on current `origin/qa` (resolve conflicts; locale/impact-map unions). Small commits, last no `[wip]`, push after each (force-with-lease after the rebase). **45-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits, no migrations, no QA data changes. No CI e2e runs.** T1/T2.

**DECIDED Hitesh 22 Dec: the number must be verified — always.** Remove the "SMS OTP OFF → saved, unverified number is enough" path built on 20 Dec:
- Applying as organiser / venue owner / artist requires `phoneVerified` (verified by SMS code). No unverified fallback, whatever the SMS OTP setting.
- Remove (or make unreachable and delete) the unverified `POST /api/users/me/phone` save path and its UI; the Profile "Mobile" row stays and always goes through `/verify-phone` (code) to add/change a number.
- If SMS OTP is switched OFF: the apply page shows a clear blocker — "Phone verification is temporarily unavailable. Please try again later or contact us." — instead of a dead end; never lets the application through.
- Admin approval screens show the verified number.
- Update/replace the 20 Dec tests for the dropped path; add: apply without a verified phone → blocked (API + UI); with verified → allowed; SMS OFF → blocker copy, API refuses.
Locales (all 12) last. Self-tests + tsc + build green.

Status file: head; what was removed; tests (fail on origin/qa where applicable); **What this touches** (apply flow, profile, auth/OTP); Human check: Google no-phone user → Profile Mobile → verify by SMS → apply as organiser works; without verifying, apply is blocked.
