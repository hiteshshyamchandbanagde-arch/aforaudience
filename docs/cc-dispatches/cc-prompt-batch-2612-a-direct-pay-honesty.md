# CC dispatch A: direct-pay honesty + naming (BUG-2612-021, 024, 025, 026) — 20 Dec

> **New branch `fix/bug-2612-021-direct-pay-honesty` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit; if not done, push a finished part and list what is left in the status file. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Do not change QA DB data. **No e2e runs** (chat runs the short PR run). Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js`. Design tokens only. One dictionary file per commit (all 12 locales for every new/changed string). Every fix gets a regression test per `docs/testing-rules.md` (self-test failing on origin/qa where logic is involved; e2e spec at 390 + 1440 for UI, written but **not run**). Decisions below are made (Hitesh + chat, 20 Dec) — do not ask.

## BUG-2612-021 (MED) — say what is true while a direct-pay booking awaits payment
1. Venue owner accepts a booking on the UPI/direct path (`src/app/dashboard/venue/bookings/page.tsx:134` uses `v.confirmedToast` for it; same pattern in venue-requests): toast **"Accepted. Waiting for {organiser} to pay ₹{amount}."** Only a really CONFIRMED booking says "Booking confirmed." (Pure helper picking the toast from the API response status + test.)
2. Organiser event page (`src/app/dashboard/organiser/events/[id]/page.tsx`): when the event's VenueBooking is AWAITING_PAYMENT / PAID_MARKED (direct pay), the venue line shows **"Venue accepted — pay ₹{amount}"** / **"Payment marked — waiting for the venue to confirm"** instead of "BOOKING PENDING", and **Check approval status** returns the same sentences. Add a **Pay now** button linking to the payment card (organiser Requests page, anchored to that booking). Amounts via the shared formatINR.
3. Venue Bookings page: when a push/notification for that booking arrives (or on window focus / visibilitychange), refetch bookings so "Payment marked" shows without F5. Keep it simple: refetch on `visibilitychange`→visible and on the existing in-app notification event if there is one.

## BUG-2612-024 (LOW) — name
The organiser page that holds venue requests + direct-pay cards: sidebar/mobile tab **"Venue requests"**, page eyebrow **"VENUE BOOKINGS"** (not "Flexible Requests" / "FLEXIBLE-RATE NEGOTIATIONS"). Flexible-rate negotiation cards keep a small per-card label "Flexible rate". Same route, rename only.

## BUG-2612-025 (LOW) — ₹ in pushes
All push/notification titles and bodies that print a rupee amount (`src/app/api/venue-bookings/[id]/route.ts:211` area, venue-booking-requests, performance direct-pay; grep `₹${` and `Rs`) use formatINR → "₹7,500". Self-test on the message builder.

## BUG-2612-026 (LOW) — empty state
Organiser Requests page: "No booking requests yet" shows only when there are **no** cards of any kind (requests and direct-pay). Spec asserts it is absent when a direct-pay card exists.

## Finish
Status file: head, tests before/after, files. **Human check (Hitesh):** venue accepts UPI booking → toast says waiting for payment; organiser event page shows "Venue accepted — pay ₹…" + Pay now; organiser marks paid → venue page updates when you come back to the tab; push shows ₹7,500; sidebar says "Venue requests".
