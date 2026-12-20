# CC dispatch: BUG-2612-019 part B, UTR as proof + payee card layout (20 Dec)

> **Continue on the existing branch `fix/bug-2612-019-bookings-action-first`** (draft PR #836). `git fetch origin && git checkout fix/bug-2612-019-bookings-action-first && git rebase origin/qa` only if qa moved (never merge). Small commits; every commit except the last ends `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. **No local Playwright, no e2e runs** (Hitesh 20 Dec) — extend specs so they are ready. Do not change QA DB data. Design tokens only. One dictionary file per commit.

## Problem (Hitesh manual QA 20 Dec, Radhe Open Mic ↔ Bandra Basement Stage)
In `src/components/dashboard/DirectPayBookings.tsx` (and the same pattern in `src/components/dashboard/PerformanceDirectPay.tsx` for artist buy-ins):
1. The payer's "UPI reference (optional)" accepted "Gdcguytgjjhgddfg". The UPI reference (UTR) is the only proof the payee can verify in their bank app; nothing says so.
2. The **payee** (venue owner; organiser for buy-ins) sees their **own** UPI ID + QR at the top of the card while deciding "did the money reach me?" — irrelevant to that decision.
3. Server error `UPI_REQUIRED` says "Add your UPI ID in your profile first…" but the setting lives in **Account Settings** (`/dashboard/venue/edit` for venue owners; check organiser/artist equivalents).

## Decisions (Hitesh + chat 20 Dec; do not ask)
1. **Payer side:** label "UPI reference (UTR) — 12 digits" + helper "Find it in your UPI app's payment details. The venue checks it in their bank app." Soft validation: if non-empty and not exactly 12 digits, show an inline warning "UPI references are usually 12 digits — check it" but still allow submit (cash payers may leave it empty). Pure helper `utrHint(value) → 'ok' | 'empty' | 'unusual'`.
2. **Payee side, order:** (a) "₹7,500 from {payer} · marked paid {date, time}" ; (b) **UTR** large/monospace with a **Copy** button, or "No reference given" ; (c) helper "Check this number in your bank or UPI app before confirming." ; (d) actions **Confirm payment received** / existing cancel ; (e) at the bottom, a collapsed `<details>` "Your payment details (what the payer sees)" containing the payee's own UPI ID + QR. Before the payer marks paid, the payee card shows "Waiting for {payer} to pay" with the same collapsed details at the bottom.
3. **Payer side keeps** UPI ID + QR at the top (they need them to pay).
4. `UPI_REQUIRED` message (server text in `src/app/api/venue-bookings/[id]/route.ts`, `src/app/api/venue-booking-requests/[id]/route.ts`, and the `upiRequired` dictionary key): "Add your UPI ID in Account Settings first, or accept as cash only." All locales.
5. Same treatment in `PerformanceDirectPay.tsx` (artist pays organiser buy-in) so both direct-pay flows match.
6. Out of scope (post-launch, logged as a feature idea): attaching a payment screenshot.

## Build (one commit each)
1. `src/lib/utr.ts` + `scripts/utr.test.ts` (fails on branch head before: module absent): '' → empty; '123456789012' → ok; ' 1234 5678 9012 ' → ok (strip spaces); 'Gdcguytgjjhgddfg' → unusual; '12345' → unusual.
2. Payer-side label/helper/warning (both components).
3. Payee-side re-order + collapsed own-details (both components).
4. UPI_REQUIRED wording (API + en).
5. Other 11 dictionaries, one per commit.
6. Extend `e2e/venue-bookings-action-first.spec.ts` (and the existing direct-pay spec if one exists) at 390 + 1440: payee card shows UTR before the QR, QR inside a closed details element; payer sees the 12-digit warning for "ABC". **Do not run.**

## Finish
Status file: pushed head, before/after for the new self-test, files touched, any changed test justified. **Human check (Hitesh):** organiser marks paid with "ABC" → sees the 12-digit warning but can submit; venue owner card shows amount + UTR + Copy first, own QR only under "Your payment details".
