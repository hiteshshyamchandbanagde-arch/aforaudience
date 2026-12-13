# CC dispatch: BUG-2612-003 + BUG-2612-004 (Hitesh manual QA, 13 Dec)

> **New branch `fix/bug-2612-003-004` off `origin/qa`.** Small commits, one dictionary file per edit/commit; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. Do not touch QA DB data (Hitesh is mid manual test on QA).

## 1. BUG-2612-003 — venue address repeats city/state
Venues created via Google Places store the full formatted address in `Venue.address` (e.g. "…Koregaon Park, Pune, Maharashtra 411001, India"), and pages append city/state again → "…411001, India, Pune, Maharashtra".
- Add a pure helper (e.g. `src/lib/venue-address.ts` → `formatVenueAddress({ address, city, state }, { withState?: boolean })`) that appends `city` / `state` only when the address does not already contain them (case-insensitive, word-boundary match; trim; handle null/empty).
- Use it at every site: `src/app/venues/[id]/VenueDetailClient.tsx` ~L142, `src/app/dashboard/venue/[id]/page.tsx` ~L168, `src/app/dashboard/organiser/events/[id]/page.tsx` ~L392, `src/app/(public)/events/[id]/EventDetailClientPage.tsx` ~L369, `src/lib/maps-url.ts` ~L62. Grep for any other `address}, {…city` pattern and include it.
- Self-test `scripts/venue-address.test.ts`: Places-style address already containing city+state → unchanged; short address ("Shop 4, FC Road") → city/state appended; null state; city as substring of another word must not count (e.g. city "Pune" vs address "Punekar Lane" → still appended). Must fail on origin/qa (helper absent = fails).

## 2. BUG-2612-004 — venue owner Bookings page after "Accept as cash only"
File: `src/app/dashboard/venue/bookings/page.tsx`.
- **Toast**: `respond(id, 'CONFIRMED', cashOnly=true)` shows `v.confirmedToast` ("Booking confirmed.") though the booking is only AWAITING_PAYMENT. Add a new key (e.g. `venueBookings.cashAcceptedToast`: "Accepted — the organiser pays you in cash. Confirm here once you've received it (within 48 hours).") in en + all 11 other dictionaries (natural wording, one file per commit) and use it when `cashOnly`.
- **Tiles stale**: confirm-receipt / cancel inside `<DirectPayBookings side="VENUE_OWNER">` never makes the parent refetch, so "This month / Total confirmed / Pending value" stay ₹0 until reload. Add an optional `onChange?: () => void` prop to `src/components/dashboard/DirectPayBookings.tsx`, call it after each successful action, and pass `fetchBookings` from the venue bookings page (leave `venue-requests/page.tsx` usage unchanged or wire the same if trivial).
- **Pending value**: accepted-but-unpaid direct-pay rows (`status === 'PENDING' && directPayStatus` in AWAITING_PAYMENT / PAID_MARKED) count nowhere. Include them in the Pending value tile (they stay out of the "Pending (n)" accept/reject list). Extract the tile maths into a pure helper (e.g. `src/lib/venue-revenue-tiles.ts`) + self-test `scripts/venue-revenue-tiles.test.ts`: confirmed direct-pay booking counts in Total + This month (IST month of fromDate); AWAITING_PAYMENT counts in Pending value; cancelled counts nowhere. Must fail on origin/qa.
- e2e: if an existing spec already drives the venue-owner cash-only accept (grep `acceptCashOnly` / `cash only` in `e2e/`), extend it to assert the new toast text; don't create new fixtures.

## Finish
Status file: pushed head, before/after per fix, files touched. Human check (Hitesh): Laugh and Vibe venue page + organiser event page show the address once; venue owner accepts a booking as cash only → new toast; confirm receipt → tiles update without reload.
