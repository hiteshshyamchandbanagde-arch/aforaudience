# CC dispatch: #838 spec trailing slash (20 Dec)

> **Continue on `fix/bug-2612-021-direct-pay-honesty`** (PR #838, head c850196). Do not rebase. One commit, no `[wip]`. 15-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** **No e2e runs.** Run `npx tsc --noEmit` + `npx tsx scripts/direct-pay-honesty.test.ts`.

Short run 50640061691: `e2e/direct-pay-honesty.spec.ts:166` (both projects) expects Pay now `href` = `/dashboard/venue-requests#booking-e2e-dp-honesty-vb`, the page renders `/dashboard/venue-requests/#booking-e2e-dp-honesty-vb` (the app uses trailing slashes, Next `trailingSlash`). The link is right. Make the spec expect the trailing-slash href exactly (if the self-test or the helper hard-codes the no-slash form, align the helper to emit the trailing-slash form so helper, self-test and DOM agree). Product behaviour unchanged. Justify in the status file.
