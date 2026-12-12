# CC dispatch: e2e label `e2e:preview-only` → Tier 1 for changes hidden behind a preview flag (Hitesh, 12 Dec: "act smartly" — cut 50-min full runs for flag-gated changes)

> **New branch `ci/e2e-preview-only-label` off `origin/qa`.** Small chunks, `[wip]` on all but the last commit. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only `scripts/e2e-select.test.ts`.

## 0. Check real data first
Read `scripts/e2e-select.mjs` (classify(), label handling, HITESH constant, `approved`), its map file, `scripts/e2e-select.test.ts`, `docs/testing-rules.md` and `docs/e2e-smart-select-workflow.md`. Note in the status file how `e2e:skip` / `e2e:full` / `e2e:approved` work today.

## Change
- New label **`e2e:preview-only`**: when present (added by HITESH — same actor check as `e2e:skip`, since chat labels with Hitesh's token), a computed **Tier 2 becomes Tier 1** (touched-area specs + smoke). Reason line: `label e2e:preview-only by <actor>: tier2 -> tier1 (change is behind a preview flag)`.
- It never lowers Tier 1 or Tier 0, never overrides `e2e:full` (full wins), and never applies to a qa→main release (the workflow already forces full there — keep it that way; add a code comment).
- For Tier 1 under this label, always include the brand/preview specs if any `src/components/brand/**`, `src/lib/new-logo-preview.ts` or header file (`HomeHeader`, `SiteNav`, `MobileTopBar`) changed: add `e2e/new-logo-preview.spec.ts` and `e2e/brand-logo.spec.ts` to `specs`.
- Unit tests in `scripts/e2e-select.test.ts`: tier2 + label → 1; label by non-HITESH → ignored; `e2e:full` + label → 2; tier1/tier0 + label unchanged; brand specs added. Show they fail on `origin/qa` and pass on the branch.
- Docs: one short paragraph in `docs/testing-rules.md` (T2 section) and `docs/e2e-smart-select-workflow.md`: *use only when every behaviour change is behind a preview flag (e.g. `?newlogo=1`) and the flag-OFF render is unchanged and asserted by a spec; the full suite still runs nightly and on every qa→main release.*

## Finish
Status file: pushed head, before/after unit tests. No Human check.
