# CC dispatch: BUG-2612-019 spec fix on PR #836 (20 Dec)

> **Continue on `fix/bug-2612-019-bookings-action-first`** (PR #836). Rebase on `origin/qa` only if needed (never merge). One commit, no `[wip]`. 20-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** **No e2e runs** (Hitesh: ask before e2e). Run `npx tsc --noEmit` only.

## Failure (run 50605371368, both projects, also on retry)
`e2e/venue-bookings-action-first.spec.ts:103` expects `data-afa-accept-cash-only` to equal `""`, but the button renders `data-afa-accept-cash-only="true"` (product is right: the primary button is "Accept as cash only"). Fix the assertion to match the rendered value (`"true"`), check the component for any other `data-afa-*` boolean attributes this spec asserts as `""` and align them the same way. Do not change product code. Justify the changed line(s) in the status file.
