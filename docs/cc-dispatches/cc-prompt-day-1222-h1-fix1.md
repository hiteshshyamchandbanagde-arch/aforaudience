# CC dispatch: 22 Dec — H1 FIX-1: verify-phone-verified spec race (BUG-2612-041)

> Existing branch **`fix/h1-small-1222`** (PR #846, head 022e4a3; check out from origin; rebase on origin/qa if needed). Last commit no `[wip]`. **25-min limit. Commit nothing named cc-autopilot-status.md. No workflow edits, no migrations, no QA data changes.**

Short run on 022e4a3: `e2e/verify-phone-verified.spec.ts:47` [mobile-chrome] failed: `apiResponse.json: Response has been disposed` at line 29 (`const body = await res.json()` inside the `/api/users/me` route mock) → then `browserContext.close: Test ended`. The mock reads a fetched response after it was disposed (navigation/test end race; second request after the page moved on). Fix the spec's mock: fetch + read the body once and cache it, or build the mocked user object without `route.fetch` (fulfil with a static JSON user that has a verified phone), and make sure all routes are unrouted/awaited before the test ends (`page.unrouteAll({ behavior: 'ignoreErrors' })` or await the navigation that triggers it). Do not weaken assertions. Run the spec 10× locally against the PR preview (`gh api repos/$GITHUB_REPOSITORY/deployments?sha=<head>` → statuses → environment_url), both projects; report.

Also noted, not yours: `welcome-role.spec.ts:103` flaky once (passed on retry) — leave it.
