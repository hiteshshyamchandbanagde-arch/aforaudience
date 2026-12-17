# CC dispatch: P1 batch A — BUG-2612-008, BUG-2612-006, BUG-2612-011 (Hitesh manual QA, 14 Dec)

> **New branch `fix/p1-door-a` off `origin/qa`.** Small commits, one dictionary file per edit/commit; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. Do not touch QA DB data (Hitesh's test event `cmxlmwm0j000002ntzt14yn6h` stays as is).

## 1. BUG-2612-008 — ticket PDF says "AMOUNT PAID" for pay-at-entry
`src/lib/ticket-pdf.ts` ~L284-307 always labels the total "AMOUNT PAID". The email already handles this (`src/lib/email.ts` ~L123 `payAtEntry` → "Due at entry"). `src/lib/ticket-delivery.ts` ~L143 already knows `booking.paymentMethod === 'AT_ENTRY'`.
- Add `payAtEntry?: boolean` to `TicketData`, pass it from ticket-delivery (and any other `generateTicketPdf` caller, e.g. the on-demand download route — grep).
- Extract a pure helper (e.g. `src/lib/ticket-amount-label.ts` → `{ label, value }`) used by BOTH the PDF and email: AT_ENTRY → label "DUE AT ENTRY", value "INR 800 · pay the organiser (cash/UPI)"; total 0 → "Free entry"; fee > 0 keeps the existing TICKET/fee split; else "AMOUNT PAID".
- Self-test `scripts/ticket-amount-label.test.ts` (fails on origin/qa: helper absent): AT_ENTRY 800, paid online 800, free 0, fee split.

## 2. BUG-2612-006 — other users see an artist's private username
Signup promises the username is "not shown publicly". Organiser sees `poo_curtaincall` / `ArtistDec13003`.
- `src/app/dashboard/organiser/events/[id]/page.tsx` ~L497: `app.artist.stageName || app.artist.user.name` → stageName || displayName || name (L444 already does this; make sure the API that feeds it selects `displayName`).
- `src/app/api/performances/direct-pay/route.ts` ~L45: `p.artist.user.name` → same fallback.
- `src/app/api/venue-bookings/direct-pay/route.ts` ~L85: owner `user.name` → displayName first.
- Add one pure helper `src/lib/public-name.ts` (`publicName({ stageName?, displayName?, name })`) and use it at these sites; grep `src/app/api` and `src/app/dashboard` for other `user.name` shown to a DIFFERENT user and switch them too (list them in the status file).
- Self-test `scripts/public-name.test.ts`.

## 3. BUG-2612-011 — Check-In list unreadable after check-in; counter counts tickets
`src/app/dashboard/organiser/events/[id]/checkin/page.tsx`:
- L421 and L468 use `background: var(--afa-mint-tint)` (#EAF3E7, a LIGHT fill) on the dark theme while row text stays light → invisible. Use a dark-theme success wash (e.g. `var(--afa-sage-tint)` + `1px solid var(--afa-sage-bright)` border) and keep text `--afa-text-primary`. No new hardcoded colours (design-token checker must stay green).
- Header "3 of 3 checked in" (L306 `countCheckedIn`) counts bookings. Show people: sum of seats per booking (+1 / companion = 1) → "9 of 9 people checked in · 3 tickets". Compute in the attendees/check-in API or a pure helper (`src/lib/checkin-counts.ts` + self-test). New/changed dictionary keys: en + 11 locales, one file per commit.
- Same for the "Reserved · Attended · No-show" line if it counts bookings — say people.
- e2e: if an existing check-in spec exists (grep `checkin` in `e2e/`), add an assertion that a checked-in row's name is visible (contrast: computed colour ≠ background) — don't create new fixtures.

## Finish
Status file: pushed head, before/after per bug, files touched, any `user.name` sites changed. Human check (Hitesh): download Tingu's PDF → "DUE AT ENTRY"; organiser applications + lineup payment cards show "Poonam/Dimpal/Manisha"; check-in list readable after check-in, header shows people.
