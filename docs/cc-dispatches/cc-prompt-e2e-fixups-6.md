# CC dispatch: e2e fix-ups 6 — #822 artist Browse Events Retry (investigate first)

> Branch `fix/p2-bugs-d` (head 3484d50). 25-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`. Do not loosen, skip or delete any test. Every commit except the last of the run ends with `[wip]`.

E2E run **49429526769** on 3484d50: 799 passed, 5 failed. The welcome-brand and onboarding fixes pass now. qa-wide failures `dashboard-i18n-artist:197` and `newlogo-icons:20` are already fixed on `qa` (#823, #816 merged) — this branch just predates them.

New failure, **chromium-desktop only, both tries**: `e2e/artist-events-load.spec.ts:31` "[BUG-2610-002] a failed load shows an error with Retry…": after `page.unroute(...)`, `alert.getByRole("button", { name: "Retry" }).click()` times out 15s — **"element was detached from the DOM, retrying"** over and over (the Retry button keeps being re-rendered). It passed on every other PR's run in the last 24h, so it is probably caused by this branch, but the branch only touches `src/app/dashboard/artist/page.tsx` (genre nudge), not the events page — so verify, don't assume.

1. **Reproduce** with Playwright (throwaway script, not committed) against this branch's Vercel preview (3484d50) AND against the current `qa` preview (find via deployments/statuses as `e2e/ci-wait-for-deployment.mjs` does), as Hrithik (`e2e/.auth` personas as the spec uses), desktop 1440: fail `/api/events` with 500 the same way and watch whether the alert/Retry button re-mounts in a loop (count mutations, log network calls to `/api/events*`, `/api/artists/me*`, `/api/auth/session*` while the route is failing and after unroute).
2. If it reproduces **only on the branch**: find the cause (e.g. something in this branch's artist layout/nudge/genre-required code re-fetching or re-keying the page on an error) and fix the product. Add a self-test pinning it (fails on 3484d50, passes after).
3. If it reproduces on **both** (qa-wide, data- or timing-dependent): don't change this branch; write the finding in the status file with the evidence, and propose the fix as a separate small branch `fix/artist-events-retry` off `origin/qa` (product fix + self-test), push it; chat opens the PR.
4. If it doesn't reproduce anywhere after 5 tries each: say so with the evidence; don't change code.
