# CC dispatch: BUG-2612-018 part A, add-phone e2e failure on PR #835 (20 Dec)

> **Continue on the existing branch `fix/bug-2612-018-add-phone-a`** (PR #835). `git fetch origin && git checkout fix/bug-2612-018-add-phone-a`; rebase on `origin/qa` only if needed (never merge). Small commits; every commit except the last ends `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data except the throwaway users the spec itself creates and deletes (T6). Design tokens only.
> **e2e (Hitesh 20 Dec: "ask me before e2e run"):** no full suite, no shards. You may run **only `e2e/add-phone.spec.ts`**, at most 3 times in total, against the #835 Vercel preview (find its URL with `node e2e/ci-wait-for-deployment.mjs <repo> <head sha>`), to diagnose and to confirm the fix. Nothing else.

## Failure (CI run 50605373150, head ed703c2, both chromium-desktop and mobile-chrome, also on retry)
`e2e/add-phone.spec.ts:84` — after `Send code`, `getByTestId('add-phone-card').getByTestId('add-phone-dev-otp')` never appears (10 s). The rest of the suite on the same preview passed the other OTP flows (login/register show devOtp), so the mock provider works on previews.

## Find the cause (check, don't assume)
Likely candidates, in order:
1. `POST /api/users/me/phone/request` returns an error, so the card shows an `ErrorBanner` and no dev OTP. Look at what the response actually is for a fresh `e2e.<digits>@example.com` user and a `70000005xx` number: `smsOtpBlock` (QA `PlatformSettings.smsOtpEnabled`), `addPhoneDecision` (INVALID_PHONE / PHONE_IN_USE / TOO_MANY), the shared per-phone send limit in `src/lib/otp.ts` (`MAX_SEND_PER_WINDOW` across purposes), or `generateAndSendOtp` throwing → 429 `OTP_SEND_FAILED`.
2. `freeTestNumber()` picks a number already on a QA user or already rate-limited.
3. The session cookie from `signIn()` is not sent to the API (401) on the preview.
4. The spec itself (selector/flow) is wrong while the feature works.
Write what you found in the status file, with the actual HTTP status + body.

## Fix
- If the product is wrong: fix the product, add/extend a self-test in `scripts/add-phone.test.ts` that fails before and passes after.
- If the spec is wrong: fix the spec (justify every changed line in the status file; never loosen, never raise timeouts, no skip).
- Either way, make the spec print the request's status + body when the dev OTP does not appear (so a future failure names its cause in the annotation).
- Run `npx tsx scripts/add-phone.test.ts`, `npx tsc --noEmit`, `node scripts/check-design-tokens.js`, then `e2e/add-phone.spec.ts` against the preview of your final pushed head (after Vercel READY).

## Finish
Status file: cause (with evidence), fix, before/after for the add-phone spec on the preview, files touched, any changed test line justified. **Human check (Hitesh):** on the #835 preview, a user without a phone adds one on /verify-phone and sees the QA code.
