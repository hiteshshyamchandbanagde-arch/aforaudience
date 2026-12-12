# CC dispatch: OTP safety guard (T6) — no real SMS outside production (Hitesh, 12 Dec: "tests must never send an OTP to any real number", top priority)

> **New branch `fix/otp-safety-guard` off `origin/qa`** (`git fetch && git checkout -b fix/otp-safety-guard origin/qa`). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]` (AGENTS.md). 45-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`** (chat wires CI). Follow `docs/testing-rules.md`. **Run NO e2e/Playwright** — this is Tier 2 and Hitesh has not OK'd a full run; unit tests, tsc, eslint only. No real MSG91 call anywhere in tests: mock `fetch`.

## Problem
`src/lib/otp.ts` `getProvider()` and `src/app/api/auth/otp/request/route.ts:38` both use `process.env.OTP_PROVIDER ?? "msg91"`. Any non-prod deploy (PR preview, branch deploy, local) with the var unset or set to msg91 sends a real SMS to whatever number a test uses. On 11 Dec the `sms-live-test` branch deploy did exactly this.

## Rule to implement
One exported resolver in `src/lib/otp.ts`, e.g. `resolveOtpProviderName(phone?: string): "msg91" | "mock"`, used by BOTH `getProvider()` and the route (replace the inline `isMock` check; no other copy of the logic):
1. **Production** (`isProductionEnv()` from `src/lib/env-guard.ts`, i.e. `VERCEL_ENV === "production"`): keep today's behaviour — `OTP_PROVIDER ?? "msg91"`, only explicit `"mock"` gives mock. (Fail-safe in prod stays.)
2. **Anywhere else** (preview, development, undefined/local): **mock**, regardless of `OTP_PROVIDER` — **except** when `OTP_PROVIDER === "msg91"` AND the normalised phone is in `SMS_TEST_ALLOWLIST` (comma-separated E.164, e.g. `+919890831785`; trim spaces; compare normalised so `+91 98908 31785` / `919890831785` match). Missing/unknown provider outside prod → mock.
3. `generateAndSendOtp` passes the phone into the resolver. `devCode` stays populated only for mock (so allowlisted real sends return no devCode).
4. In the route, the LOGIN no-user / no-phone branch has no phone yet → call the resolver without a phone (→ mock outside prod), so QA keeps its honest errors.
5. Update the comments on `MockOtpProvider` / `getProvider` to describe the new rule. Add `SMS_TEST_ALLOWLIST` to `.env.example` (or the env docs file the repo uses) with a one-line note: Preview only, never needed in Production.

## Tests (T1) — new `scripts/otp-provider-guard.test.ts`, run with `npx tsx`
Stub env per case and stub global `fetch` (count calls; fail the test on any call to `control.msg91.com` that the case does not expect). Cover at least:
- preview + `OTP_PROVIDER=msg91` + number NOT in allowlist → resolver `mock`, zero MSG91 calls
- preview + `OTP_PROVIDER=msg91` + allowlisted number (spaced/unprefixed variants too) → `msg91`
- preview + `OTP_PROVIDER` unset → `mock`; preview + unknown value (`"twilio"`) → `mock`
- `VERCEL_ENV` undefined (local) + msg91 + non-allowlisted → `mock`
- production + unset → `msg91`; production + `msg91` → `msg91`; production + `mock` → `mock`
- route's no-phone call outside prod → `mock`
Test the resolver directly; if exercising `generateAndSendOtp` needs Prisma, stub it or keep that to the resolver + a provider-send test with mocked fetch. Show the test **fails on `origin/qa`** (resolver absent / old logic) and passes on the branch — record both in the status file.

## CI fix — `e2e/ci-wait-for-deployment.mjs`
Two PRs sharing one head SHA picked the other branch's deployment (handoff 11 Dec). Add an optional 3rd arg `<ref>` (branch name). When given, only accept a deployment whose `deployment.ref === ref` (still skip production); without it, behave exactly as today (e2e.yml on qa keeps working). Update the usage line + header comment. Add a small unit test `scripts/ci-wait-for-deployment.test.mjs` for the selection logic (extract a pure `pickDeployment(deployments, ref)` helper so it's testable without network). Chat will pass `${{ github.event.pull_request.head.ref }}` from `e2e-preview.yml` — do not touch the workflow.

## Verify
`npx tsx scripts/otp-provider-guard.test.ts`, `node scripts/ci-wait-for-deployment.test.mjs`, existing `scripts/*otp*` / `*msg91*` tests if any, `npx tsc --noEmit`, eslint on touched files. `grep -rn 'OTP_PROVIDER' src` → only the resolver reads it.

## Finish
Status file: pushed head, files changed, before/after for the new tests, the exact CI lines chat must add to `design-tokens.yml` (unit-test step) and `e2e-preview.yml` (3rd arg). **Human check:** none for UI; Hitesh — optional `SMS_TEST_ALLOWLIST` in Vercel Preview only.
