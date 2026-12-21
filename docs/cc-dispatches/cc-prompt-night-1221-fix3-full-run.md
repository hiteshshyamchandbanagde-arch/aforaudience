# CC dispatch: NIGHT 21 Dec — FIX-3: remaining failures from the full run on 4b75a95 (run 50854304161: 6 failed beyond ticket-actions, which FIX-2 fixed)

> Existing branch **`night/2026-12-21`** (check out from origin; rebase on origin/qa if moved; never merge). One commit per item; last commit no `[wip]`; push after each. **45-min limit.** **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. No migrations. No QA data changes.** T2: no skip/only/fixme, no raised timeouts, no deleted assertions; every changed existing test gets a one-line justification.
>
> **Verify against a preview, not locally:** use the preview of the CURRENT branch head before your changes — find it with `gh api repos/$GITHUB_REPOSITORY/deployments?sha=<head sha>` → statuses → environment_url (public; E2E_DATABASE_URL set). A full e2e run may be using the shared QA fixtures: run ONLY the specs named below, one project at a time, no shards. For product fixes you can't see on the old preview, rely on unit/self-tests + reasoning and say so.

## 1. `e2e/colour-rules.spec.ts:119` (both projects) — old contribution-line regex
Expects `/people supporting (.+'s show|the show at )/`; GEN-2612-016 (approved) replaced it with "You're the first to book for {event}." / "{n} seats booked so far for {event}." (+ seats-left line). FIX-1 updated the heading at :113 but missed :119. Update to the new copy (assert one of the two approved line shapes). Grep every spec for `people supporting` / `helps decide` and update the same way.

## 2. `e2e/register-fit.spec.ts:81` (both) — /register no longer fits a 1440×864 window
`form fits 864 px (page 970, Google block 89)` → 881 > 864 (17 px too tall). Something tonight grew /register (suspects: BUG-2612-045 changed the /register header/redirect for signed-out users; any new banner, label, notice or spacing from G2/G3; SessionGuard). Find exactly which element got taller (compare against qa's /register at 1440×864) and fix the PRODUCT so the form fits again with field order unchanged. Do not change the spec.

## 3. `e2e/artist-browse-events.spec.ts:96` (mobile) — `artist-poster-card-390.png` screenshot diff
Two possible causes — check both from the actual screenshot: (a) BUG-2612-051 (approved) moved posters to the v2 logo → the baseline must be regenerated, ONLY if the logo is the sole difference; (b) data dependence: like :97 (fixed in FIX-1), the "first card" may now be Hitesh's manual-QA event, not the fixture → make :96 screenshot the SAME fixture-controlled card :97 now targets (data-independent), then regenerate. Never bake real QA data into a baseline. Regenerate 390 (+1440 if it exists) against the preview, ubuntu + chromium.

## 4. `e2e/push-account-switch.mobile.spec.ts:80` (new spec, BUG-2612-048) — user A's subscription never recorded
`ownersOf(endpoint)` stayed `[]` (expected `[a.id]`) for 25 s. Find out whether the product's subscribe/relink path doesn't run in this flow (permission state, SW registration on the preview, VAPID key env on previews, the relink only firing on certain loads) or the spec's push mock/setup is wrong. Fix the product if users would hit it; otherwise fix the spec's setup (not the assertion).

## Finish
Status file: head; per item: cause, fix, preview result per project; changed tests with justification; tsc/self-tests/build if code changed. **What this touches.**
