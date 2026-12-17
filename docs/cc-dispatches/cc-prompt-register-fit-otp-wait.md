# CC dispatch: register-fit nightly red: wait for the SMS OTP flag before measuring

> **New branch `fix/register-fit-otp-wait` off `qa`** (`git fetch && git checkout -b fix/register-fit-otp-wait origin/qa`). Small chunks, commit + push after each (AGENTS.md). 30-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Test-only change: do not touch `src/` or any screenshot baseline.** **Run NO Playwright/e2e locally**: Hitesh approved one e2e run (7 Dec), which is the PR's e2e-preview, opened by chat. Don't open a PR.

## The failure (T3: nightly red 3x, same test)
E2E (QA) runs 47630637542 and 47657820748 (and preview 47570218473): `e2e/register-fit.spec.ts:54` [GEN-2609-002], **mobile-chrome only**:
`Expected an image 358px by 855px, received 358px by 831px` (`register-card-390.png`).

## Cause (chat's diagnosis)
24 px = the phone-field hint `tr.registerPage.otpHint` ("Used to verify your account with a one-time code."), margin included. `RegisterForm.tsx` renders it only when `smsOtpEnabled === true`, a state set **after** `fetch("/api/auth/sms-otp")` resolves (17 Nov toggle). QA has `smsOtpEnabled = true` (checked in `PlatformSettings` 7 Dec), and the Oct baseline includes the hint. `openRegister()` waits only for `input[name="confirm"]` and fonts, so the screenshot races the flag. A cold function for that route loses the race every time. Desktop measures height too, so the same race can hit it.

## Fix (commit 1)
In `e2e/register-fit.spec.ts`, `openRegister(page)`:
- Start `page.waitForResponse(r => r.url().includes("/api/auth/sms-otp"))` **before** `page.goto`, await it after; read `enabled` from its JSON.
- If `enabled`: `await expect(page.getByText(<en otpHint>)).toBeVisible()` (import the string from the en dictionary if other specs do that, else a literal with a comment naming the key). If not enabled, assert the hint is absent.
- Comment why (the hint arrives after an async flag fetch; without the wait the card is 24 px short).
No baseline change, no tolerance change, no timeout raise (T2). The 390 baseline stays as it is (it already has the hint).

## Regression proof (commit 2, T1)
Add a second test in the same spec, `[GEN-2609-002] the card is measured only after the SMS OTP flag arrives`: `page.route("**/api/auth/sms-otp", ...)` delays the real response ~3 s (`route.fetch()` then `fulfill`), then runs `openRegister` and asserts the hint is visible (when enabled) before any measurement. Against the old `openRegister` this would fail (hint absent at screenshot time); say so in the status file with the reasoning. Mobile and desktop both.

## Checks
tsc, eslint on the spec. Status file: pushed head, what changed, why no baseline moved. **Human check:** none (test-only).
