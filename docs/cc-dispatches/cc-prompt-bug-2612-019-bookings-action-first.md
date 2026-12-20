# CC dispatch: BUG-2612-019, venue Bookings page puts pending requests first (20 Dec)

> **New branch `fix/bug-2612-019-bookings-action-first` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. **No local Playwright, no e2e runs** (Hitesh 20 Dec: no e2e until he says) — still write/extend the e2e spec so it is ready. Do not change QA DB data. Design tokens only. Read `docs/design.md` first. One dictionary file per commit. Independent of PR #835 (fix/bug-2612-018-add-phone-a); do not touch its files beyond what this needs.

## Problem (Hitesh manual QA 20 Dec, laptop, Vinayak)
`src/app/dashboard/venue/bookings/page.tsx` order is: revenue tiles → month calendar → **Pending** → Past. The only thing the owner must act on is below a full screen (worse on phone). Pending card shows only the date. Event "Radhe Open Mic" sells 100 seats at an 80-capacity venue with no warning. Owner has no UPI: tapping the primary **Confirm** fails with "Add your UPI ID in your profile first, or accept as cash only." (`UPI_REQUIRED`) and only then "Accept as cash only" appears (`cashOnlyFor` state).

## Decisions (Hitesh + chat 20 Dec; do not ask)
1. **Order:** "Needs your action (N)" section (the pending list, renamed heading; hidden when N = 0 — then the tiles come first as today) → revenue tiles → calendar → past requests. On phone (< 640px) the calendar is collapsed to a one-line "December 2026 · N bookings" toggle that expands the existing calendar; desktop unchanged.
2. **Pending card content:** date + start–end time + duration + rate maths, e.g. "27 Dec 2026 · 20:00–23:00 · 3 hr × ₹2,500 = ₹7,500" (HOURLY); DAILY: "N day(s) × ₹X"; FLEXIBLE: just the amount. Use the event's startTime/endTime and the venue's rate (whatever the bookings API already returns; if it doesn't, extend `GET` for this page to include event `startTime`, `endTime`, `totalSeats` and venue `capacity`, `rateType`, `hourlyRate`, `dailyRate` — read-only, no schema change). Reuse the existing half-hour duration helper (`storedDurationHours`) so 2.5 h shows "2.5 hr".
3. **Capacity warning** on the card when event seats > venue capacity: warning line "This event is selling {seats} seats — your venue holds {capacity}." (warning token colour, not an error). Pure helper.
4. **No UPI → cash-only first:** if the owner has no UPI ID (VenueOwner.upiId / upiQrUrl both empty — read it the way the page or profile already does), the card's primary button is **"Accept as cash only"** (calls the existing `respond(id, 'CONFIRMED', true)`), plus a secondary text link "Add UPI to accept online payment" → the existing UPI settings place (Account Settings / profile; find the current route). Reject stays. With UPI set: today's buttons unchanged. The server `UPI_REQUIRED` path stays as a safety net.
5. **Same action-first order on `src/app/dashboard/venue-requests/page.tsx`** (flexible requests): pending/needs-response requests above everything else on that page. No other change there.
6. Out of scope: blocking event creation when seats > venue capacity (separate ticket later), organiser pages.

## Build (one commit each)
1. Pure helper `src/lib/venue-pending-card.ts`: `pendingCardLine({date,startTime,endTime,rateType,hourlyRate,dailyRate,amount})` and `capacityWarning(seats, capacity)` and `primaryAction(hasUpi)`. Self-test `scripts/venue-pending-card.test.ts` — fails on origin/qa (module absent): 20:00–23:00 HOURLY 2500 → "3 hr × ₹2,500 = ₹7,500"; 19:00–21:30 → 2.5 hr; seats 100/cap 80 → warning; 80/80 → none; capacity null → none; hasUpi false → 'CASH_ONLY'.
2. API read extension if needed.
3. Bookings page re-order + phone calendar toggle.
4. Card line + capacity warning + cash-only-primary buttons.
5. venue-requests page order.
6. i18n: new keys in `en`, then each other dictionary, one file per commit.
7. e2e: extend the existing venue bookings spec (or add `e2e/venue-bookings-action-first.spec.ts`) at 390 + 1440: pending section above the calendar; card shows time range + duration; no-UPI owner sees "Accept as cash only" as primary; capacity warning shown when seats > capacity. Use fixtures/helpers, clean up. **Do not run it.** Update baselines only where the page changed; justify in status file.

## Finish
Status file: pushed head, before/after for the self-test, files touched, any changed test justified. **Human check (Hitesh):** laptop + phone as Vinayak → Bookings: "Needs your action" is first; card reads "27 Dec 2026 · 20:00–23:00 · 3 hr × ₹2,500 = ₹7,500", shows the 100 vs 80 seats warning, primary button "Accept as cash only".
