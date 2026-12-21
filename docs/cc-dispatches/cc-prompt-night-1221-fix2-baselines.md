# CC dispatch: NIGHT 21 Dec — FIX-2: ticket-actions baselines (item 3) + temp-admin storage (item 8) from FIX-1

> Existing branch **`night/2026-12-21`** (check out from origin; rebase on origin/qa if moved; never merge). Last commit no `[wip]`, others `[wip]`; push after each. **40-min limit.** **Commit nothing named cc-autopilot-status.md. Do not edit `.github/workflows/*`. No migrations. No QA data changes.**
>
> **Run e2e ONLY against the existing preview** of the branch head 4b75a95: `PLAYWRIGHT_BASE_URL=https://aforaudience-ef0e7zmot-hitesh-shyamchand-bangade-s-projects.vercel.app` (public; `E2E_DATABASE_URL` is set). **A full e2e run is using the shared QA fixtures right now** — run ONLY the two specs below (and the auth/setup project they depend on), nothing else, no shards, no `--repeat-each`.

## Item 3 — `e2e/ticket-actions.spec.ts:53` and `:57` (mobile-chrome)
Baseline 340×296 → actual 340×354 since BUG-2612-029 added "Tag friends" to the My Tickets card. Run the spec against the preview, open the actual screenshot and describe it in the status file: the ONLY change must be the new Tag friends action, and the spec's own rules must hold (every label on one line, 44px targets). If so, regenerate exactly these baselines with `--update-snapshots` against the preview (same project/OS as CI: this runner is ubuntu + chromium, like e2e-preview) and commit only those PNGs, one-line justification. If anything else moved (wrap, overlap, cut label), fix the layout instead and regenerate after.

## Item 8 — `e2e/admin-paid-bookings.spec.ts:20` (mobile, smoke step): "Error reading storage state e2e/.auth/temp-admin.json"
Find which setup writes `temp-admin.json` (playwright.config projects / globalSetup / a setup spec) and why it was missing in the Tier-1 smoke step: (a) tier selection didn't include the setup for the smoke step (infra/test-config — then fix e2e-select / impact-map so the dependency always runs; NOT a workflow edit), or (b) tonight's auth changes (BUG-2612-045 no-store / SessionGuard / sign-out hard navigation / /register redirect; BUG-2612-048 relink on load) broke the admin sign-in setup. Reproduce against the preview: run the setup + this one spec on mobile-chrome. Fix the cause (product if (b)). Report which it was.

## Finish
Status file: head; item 3 screenshot description + justification; item 8 cause + fix + local-vs-preview result; tsc/self-tests/build if code changed. **What this touches.**
