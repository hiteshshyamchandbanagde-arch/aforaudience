# CC dispatch: offline ticket card test must not depend on Atul's other tickets

> New branch **`test/offline-card-isolation`** off `origin/qa`. 25-min limit. **Only `e2e/offline-tickets.spec.ts` may change** (plus a helper under `e2e/helpers/` if really needed). No app code, no baseline PNG, no threshold, no docs. One commit, no `[wip]`, push once. Commit nothing named cc-autopilot-status.md. No PR (chat opens it). Don't run the whole suite. **Don't delete, cancel or edit any QA booking.**

Run 49557376004 (PR #826, head 1def3bc): `offline-tickets.spec.ts:148` fails at both sizes on `offline-ticket-card-{390,1440}.png`, about 1,650-1,740 px, same image size. It passed at midday in run 49481410054 (PR #824). #826 doesn't touch `src/app/tickets` or `src/lib/offline-tickets.ts`. Since then Hitesh, testing by hand, made a +1 ticket for Atul: booking `cmxork1d5000002qg743xbzf9` on "Why Laugh Show -001", 29 Dec. **Unproven theory:** that card now sits before "Mixed Bag Comedy Lineup", so the shot starts at a different, fractional position and its text and edges anti-alias differently.

1. **Prove the cause.** Get the failed images: `gh run download 49557376004 -n playwright-test-results`, and look at expected, actual and diff. Then run this one test on unmodified `origin/qa`, both projects: once as the data is now, once with the response of `/api/bookings/my` filtered in the browser to exclude that booking. Report px differences for each.
2. **If the theory holds:** make the test own its data: intercept `/api/bookings/my` for this spec and keep only the seeded booking(s) the baseline was made with (match by id, pass the rest of the real response through untouched). Make sure the interception also works with the service worker. The unchanged baselines must pass, 3 runs per project, with Atul's extra ticket still in the database. The test's real assertions (offline snapshot, QR decode, banner, no redirect) stay as they are.
3. **If it doesn't hold:** change nothing, push nothing, and describe exactly what differs in the pictures and where it comes from.

Status file: cause, the px numbers, runs, `git diff --stat`.
