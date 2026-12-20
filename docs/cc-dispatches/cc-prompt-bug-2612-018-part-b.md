# CC dispatch: BUG-2612-018 part B — Profile Mobile row + partners must have a phone (20 Dec)

> **New branch `fix/bug-2612-018-add-phone-b` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit; if not done, push a finished part and say what is left. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data (test users the specs create/delete are fine, T6). **No e2e runs** (chat runs the short PR run) — write specs at 390 + 1440. Self-tests for logic (fail on origin/qa). One dictionary file per commit, all 12 locales. Design tokens only. Decisions below are made (Hitesh 20 Dec: "partners — venue owner, organiser, artist — MUST have a phone"); do not ask.

## Context
Part A (#835, merged) added `AddPhoneCard` + `POST /api/users/me/phone/{request,verify}` (PHONE_ADD OTP, saved only after a correct code) on /verify-phone. Gate logic: `src/lib/phone-gate.ts` (SMS OTP ON on QA, **OFF on prod**). Partner apply APIs: `src/app/api/{venue-owners,organisers,artists}/apply/route.ts`; UI in `src/app/profile/page.tsx` (+ `GenrePicker.tsx`). Today a Google user with no phone (Poonam) applied as venue owner with no prompt, and a no-phone venue owner cannot publish a venue.

## Build
1. **Profile → Mobile row** (`src/app/profile/page.tsx`): shows "+91 98xxx xx690 · Verified" / "Not verified" / "No mobile number". Action **Add** / **Change** opens AddPhoneCard inline (same component; change = code to the NEW number, old kept until verified). Hidden actions while SMS OTP is OFF (see 3).
2. **Partner apply requires a phone** — one pure helper `partnerPhoneRequirement(user, settings)` in `src/lib/phone-gate.ts` (+ self-test), used by all three apply routes and the apply UI:
   - SMS OTP **ON**: user must have a phone **and** `isVerified`. Else 403 `{ code: 'PHONE_REQUIRED' }`.
   - SMS OTP **OFF**: user must have a phone saved (verification impossible). Else 403 `PHONE_REQUIRED`.
   - UI: before the apply form (or on submit), if the requirement fails, show AddPhoneCard (SMS ON) / the save-number field (SMS OFF) with "Venue owners, organisers and artists need a mobile number so audiences and partners can reach you." After success, continue the apply flow without losing the form.
3. **Saving a number while SMS OTP is OFF** (prod today): `POST /api/users/me/phone` `{ phone }` saves a valid, unused +91 number **without** setting `isVerified` (same normalise + PHONE_IN_USE generic error as part A); 404 while SMS OTP is ON (then the OTP path is the only way). Profile Mobile row uses this path when SMS is off. Self-test for the decision.
4. Existing partners with no phone are **not** blocked from using what they already have (only new applications) — the venue publish gate stays as it is.
5. Specs (`e2e/partner-phone-required.spec.ts`, @needs-db, throwaway users, T6): no-phone user → Apply as Organiser → sees phone step → adds number via dev OTP → application submits; Profile row shows Verified. Do not run.

## Finish
Status file: head, self-tests before/after, files, any changed test justified. **Human check (Hitesh):** Google account with no phone → Profile shows "No mobile number" + Add → verify with QA code → "Verified"; Apply as Venue owner with no phone → asked for the number first, then the form continues.
