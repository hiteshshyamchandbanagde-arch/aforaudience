# CC dispatch: #836 past-request row baseline at 390 (20 Dec)

> **Continue on `fix/bug-2612-019-bookings-action-first`** (PR #836, head ec148f5). Do not rebase. One commit, no `[wip]`. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change product code or QA data.
> **e2e (Hitesh OK 20 Dec):** run **only** `e2e/venue-past-requests-icons.spec.ts`, mobile-chrome project, against the #836 preview (URL: `node e2e/ci-wait-for-deployment.mjs <repo> ec148f5...`), at most 3 times. Nothing else.

## Why
Tier 1 run 50621791222: `past-request-row-390.png` expected 342×162, received 342×161 (2001 px, 4%). #836 collapses the month calendar on phones (BUG-2612-019), which shifts the Past Requests row by 1 px; the row markup is unchanged and desktop (1440) passes. Intended layout change → new 390 baseline.

## Do
1. Run the spec once as-is (mobile-chrome) to confirm the same failure.
2. `--update-snapshots` for that spec, mobile-chrome only; commit only `past-request-row-390.png` (if any other snapshot file changes, stop and report instead).
3. Run the spec again (mobile-chrome + chromium-desktop): both green.
Status file: before/after, the snapshot dimensions before/after, justification.
