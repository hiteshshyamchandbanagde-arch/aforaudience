# CC dispatch: BUG-2612-018 part A, let a user with no phone add one (20 Dec)

> **New branch `fix/bug-2612-018-add-phone-a` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. No local Playwright. Do not change QA DB data. Design tokens only. Read `docs/design.md` and `docs/testing-rules.md` first. One dictionary file per commit.

## Problem (Hitesh manual QA, 20 Dec, QA, Nord 4)
A Google sign-up has `phone = null`. With SMS OTP ON (QA) every phone-gated action is a dead end because **nothing in the app can add a phone**:
- `src/components/WelcomeSequence.tsx` step says "No phone number on file yet — you can add one anytime from your profile" (`noPhoneOnFileMessage`) — false, /profile has no phone field.
- Banner "Verify your phone to book" → `src/app/verify-phone/page.tsx` shows "…sent to **your number on file**" (`phoneOnFileFallback`) and the Send button is disabled (`disabled={!phone}`, `sendCode` returns on `!phone`).
- Every `requirePhoneVerification()` gate (`src/lib/verification.ts`; used by venues POST/PATCH publish, events POST/PATCH publish, applications, plus-ones, venue-booking-requests confirm, organiser payout-account) returns a 403 toast with no way forward. Reproduced: venue "PooName open mic" stuck in DRAFT.
- `PATCH /api/users/me` accepts no phone; `/api/auth/otp/verify` only marks an existing phone verified.
Live today: SMS OTP OFF → gate waived (`src/lib/phone-gate.ts`), so live users are not blocked yet; this must work before SMS OTP is switched ON at prod.

## Decisions (Hitesh + chat 20 Dec; do not ask)
1. **One shared component** `src/components/AddPhoneCard.tsx`: +91 10-digit input (reuse the existing register-page phone input/validation + the OTP input/hooks already used by verify-phone: `hookSendCode`/`hookVerifyCode` or their underlying fetches), Send code → code input → Verify. Shows the QA devOtp box like verify-phone does. Calls `onVerified(phone)` on success.
2. **Server: new endpoints, session required** (`src/app/api/users/me/phone/request/route.ts`, `.../phone/verify/route.ts`):
   - Both return the `smsOtpBlock` 404 when SMS OTP is off.
   - request: validate/normalise the Indian mobile exactly like register does; if the number belongs to **another** user → 409 `{ code: "PHONE_IN_USE", error: "This number is linked to another account. Sign in with it instead." }` (never reveal which account); else `generateAndSendOtp(phone, "PHONE_ADD")`. Add `"PHONE_ADD"` to the Otp purpose comment/union. Per-user cap: max 5 PHONE_ADD requests per 24 h → 429 `{ code: "TOO_MANY_REQUESTS" }` (count Otp rows for that phone+purpose or add a small in-route check; no migration).
   - verify: `verifyOtp(phone, code, "PHONE_ADD")`; on success, in one write set `phone = <normalised>` and `isVerified = true` for the session user. Unique-constraint race on `phone` → same 409 PHONE_IN_USE. **The phone is never written before a correct OTP.** Changing an existing number uses the same flow (OTP to the NEW number).
   - Refresh-friendly: return `{ ok: true, phone }`; client calls `update()` so `session.user.needsPhoneVerification` is recomputed.
3. **/verify-phone**: when the user has no phone → render `AddPhoneCard` (heading stays; intro becomes "Add your mobile number — we'll text you a one-time code."). When a phone exists → today's flow unchanged. Remove the `phoneOnFileFallback` path. After success → go to `next` (existing behaviour).
4. **Gate errors get a way forward**: `requirePhoneVerification` adds `code: "PHONE_NOT_VERIFIED"` to its 403 body (keep `error` text). Find the client toasts for those 403s (venue create/edit, event create/edit, applications, plus-ones, venue booking confirm, payout account); where the response `code === "PHONE_NOT_VERIFIED"`, show the toast with a **"Verify now"** action/link → `/verify-phone?next=<current path>`. If the shared toast has no action support, add an optional `{ actionLabel, href }` to it (one place), don't build per-page UI.
5. **WelcomeSequence no-phone step**: replace the false copy with `AddPhoneCard` inline plus a "Not now" that skips (audience may skip; partner requirement is part B). When SMS OTP is off, skip this step exactly as today.
6. Draft toasts `draftUnverified` / `savedDraftVerify` ("…without hassle"): reword to "Saved as draft. Verify your mobile number to publish it." and add the same "Verify now" action.
7. Hidden entirely when SMS OTP is off (server 404 + client checks `needsPhoneVerification`/settings as the banner already does).
8. **Out of scope (part B, separate dispatch):** Profile "Mobile number" row (Add/Change), partner apply (venue owner/organiser/artist) requiring a verified phone. Do not start them.

## Build (one commit each)
1. Pure helper `src/lib/add-phone.ts` (normalise + decide: `addPhoneDecision({ sessionUserId, existingOwnerId, smsOn, recentRequests })` → ok | PHONE_IN_USE | SMS_OFF | TOO_MANY). Self-test `scripts/add-phone.test.ts` — fails on origin/qa (module absent): other owner → PHONE_IN_USE; same user re-adding own number → ok; SMS off → SMS_OFF; 6th request → TOO_MANY; bad number → invalid.
2. Endpoints + `PHONE_NOT_VERIFIED` code in `verification.ts`. Extend `scripts/phone-gate.test.ts` (or a new test) to assert the 403 body carries the code.
3. `AddPhoneCard` + /verify-phone no-phone state.
4. Toast action + wire the gate toasts listed in decision 4.
5. WelcomeSequence step + draft toast copy.
6. i18n: new keys in `en` then each of the other 11 dictionaries, natural wording, **one file per commit**.
7. e2e `e2e/add-phone.spec.ts` at 390 + 1440: create (via existing helpers) a user with `phone = null`, `isVerified = false`; open /verify-phone → input visible, Send enabled; enter a `70000005xx` number → QA devOtp → verify → redirected to `next`, banner gone; DB shows phone set + isVerified. Second case: a number already used by another fixture user → "linked to another account" shown, DB unchanged. Clean up created users. Screenshot baselines only for the new card.

## Finish
Status file: pushed head, before/after for the self-test (fails on origin/qa, passes on branch), files touched, any changed test justified, CI link. **Human check (Hitesh):** on QA, the existing Google account poonambokadebangade@gmail.com (no phone) → Verify banner → add 82610 81811 → real SMS → verified; then venue "PooName open mic" → Edit → Save & Publish succeeds. Also: a publish attempt while unverified shows "Verify now" and lands back on the page after verifying.
