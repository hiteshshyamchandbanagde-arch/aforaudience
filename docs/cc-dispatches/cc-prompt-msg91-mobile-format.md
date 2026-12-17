# CC dispatch: MSG91 OTP mobile number format (M3 prep)

> **New branch `fix/msg91-mobile-format` off `origin/qa`.** No PR (chat opens it as draft). Small chunks, commit + push after each; every commit except the last ends its subject with `[wip]`. 30-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** **Do not edit `.github/workflows/*`.** Follow `docs/testing-rules.md`.

## Why
`src/lib/otp.ts` `Msg91OtpProvider.send()` posts `mobile: phone.startsWith("+") ? phone : "+91" + phone` to `https://control.msg91.com/api/v5/otp`. MSG91's v5 OTP API takes the number **with country code and no `+`** (`91XXXXXXXXXX`). Real sends start once DLT + PE-TM are live (template 1277179663905670768, sender AFASKP).

## Do
1. Extract a pure helper (e.g. `toMsg91Mobile(phone: string): string` in `src/lib/otp.ts` or a small `src/lib/msg91.ts`): strip spaces, dashes and a leading `+`; a 10-digit Indian number gets `91` prefixed; `91XXXXXXXXXX` (12 digits) stays; `0XXXXXXXXXX` → drop the 0, prefix 91. Anything else throws a clear error (don't send).
2. Use it in `send()`. No other behaviour change; mock provider untouched.
3. Unit self-test `scripts/msg91-mobile.test.ts` (runs with the other script tests): `+919876543210`, `9876543210`, `919876543210`, `098765 43210`, `+91 98765-43210` → `919876543210`; `12345`, `+14155550123` → throws. Must fail on `origin/qa` (helper missing) and pass on the branch.
4. tsc, eslint on touched files, all script tests.

## Finish
Status file: pushed head, tests added, before/after. Human check: real SMS on QA after MSG91 env vars are set (Hitesh's phone).
