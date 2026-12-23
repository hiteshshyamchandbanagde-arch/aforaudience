# CC dispatch: 23 Dec evening, B1+B2 FIX-2 - raw button on the venue-lost banner

> Work on the EXISTING branch **`fix/artist-cancel-1223`** (PR #860; it now contains B1 + B2). Do not rebase unless `origin/qa` changed app code. **10-min limit**, one small commit, NO `[wip]` in its subject. No workflow edits, no locales, no e2e runs.

`node scripts/check-design-tokens.js` and `node scripts/design-token-ratchet.js` fail on one line: `src/app/dashboard/organiser/events/[id]/page.tsx` has a raw `<button ... data-afa-venue-lost-cancel>`. Use the app's Button component in its link/quiet variant (see docs/design.md), keep `data-afa-venue-lost-cancel` and the behaviour. Do not use a `token-ok` exemption and do not touch the baseline.

Run and report: both design scripts (BASE_REF=origin/qa), `npx tsc --noEmit`, `npm run build` if it fits the limit, all scripts/*.test.ts, and the two specs `e2e/venue-safety-1223.spec.ts` and `e2e/artist-cancel-1223.spec.ts` (they now sit on one branch).

Status file: head; results.
