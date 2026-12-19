# CC dispatch: GEN-2612-006c, make organiser-sales-split.spec independent of Omkar's account language (20 Dec)

> **Existing branch `fix/gen-2612-006b-by-event-split`** (PR #834, head 0416726): `git fetch && git checkout fix/gen-2612-006b-by-event-split && git reset --hard origin/fix/gen-2612-006b-by-event-split`; if origin/qa moved, `git rebase origin/qa` (never merge). One small commit (no `[wip]`), push, status file (do NOT commit it), stop. 20-min limit. **Do not edit `.github/workflows/*`.** No app code changes. Do not change QA DB data. No local Playwright.

## Failure (PR #834 Tier 1 run 50527508978, failed twice → Testing Rule 4)
`[mobile-chrome] e2e/organiser-sales-split.spec.ts:113 [GEN-2612-006] Event sales: Collected + Due at entry…` line 121 expected "Expected total ₹1,820", got Spanish ("Cobrado… Total previsto ₹1,820…") and on retry Telugu. Amounts were right. Cause: `e2e/dashboard-i18n-organiser.spec.ts` changes Omkar's **account language** while this spec runs in parallel on another worker; the run also warned "omkar…'s account language was en; put back to none".

## Do
- Find how the dashboard picks its language (account language vs cookie/header; see `src/lib/i18n/` and the i18n specs' helpers). Make `organiser-sales-split.spec.ts` render English **regardless of Omkar's account language**, without touching shared state: e.g. intercept the request that supplies the account language for this page and return en/none, or whatever per-page override the i18n specs already use. Apply it to every test in the file (a `beforeEach`). Do not weaken any assertion, add retries, raise timeouts or skip.
- If a per-page override is impossible without app changes, instead stop and say so in the status file (do not change `dashboard-i18n-organiser.spec.ts` behaviour).
- `npx tsc --noEmit` clean; `playwright test --list` shows the file.

## Finish
Status file (T7): mechanism used, pushed head, why it's race-proof. Note for chat: `dashboard-i18n-organiser` mutating a shared persona's language is a wider flake source (other organiser specs may hit it): list any other spec on Omkar that asserts English text without such an override.
