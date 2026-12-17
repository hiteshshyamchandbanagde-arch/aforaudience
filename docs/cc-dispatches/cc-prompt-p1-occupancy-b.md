# CC dispatch: P1 batch B — BUG-2612-009 seat occupancy (Hitesh manual QA, 14 Dec)

> **New branch `fix/p1-occupancy-b` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. No schema migration unless unavoidable (if needed: stop, describe it in the status file, don't apply). Do not touch QA DB data.

## Problem
Why Laugh Show -001 (GA, 100 seats): Tingu 4 + Bandu 4 (pay at entry) + Bandu's +1 for Poonam (₹0, `seats {}`) → page says "99 left" (should be 91).
- `Event.availableSeats` is only decremented by `src/lib/plus-one.ts` ~L63; normal bookings never touch it (`src/lib/ticket-delivery.ts` ~L213 comment says so). GA listing/detail/seat picker show `availableSeats`; `src/app/api/events/route.ts` ~L89 recomputes only for NUMBERED venues; `src/app/api/events/[id]/owner/route.ts` ~L59-77 similar.
- `POST /api/bookings` capacity check (~L300-340) sums `Booking.seats` JSON — a +1 booking has `seats {}`, so +1 guests take a real place at the door but are never counted → overbooking by the number of +1s.
- +1 ticket card shows Tier "—" / Qty "—".

## Fix
1. Pure helper `src/lib/event-occupancy.ts` (file exists — add to it) e.g. `seatsHeld(bookings)` / `gaAvailable(event, bookings)`: CONFIRMED + unexpired PENDING; a booking with empty `seats` that has a PlusOne counts as 1 General. Self-test `scripts/ga-occupancy.test.ts` (Tingu 4 + Bandu 4 + one +1 on 100 → 91; cancelled ignored; expired pending ignored). Must fail on origin/qa.
2. Use it everywhere GA availability is shown or enforced: events list, event detail, seat picker (`events/[id]/seats`), owner route, sales route, and the `POST /api/bookings` GA capacity check. Stop relying on `Event.availableSeats` for GA (keep the column; plus-one.ts decrement can stay or be removed — say which in status).
3. `src/lib/plus-one.ts`: new +1 bookings store `seats: { General: 1 }`, and the +1 path must respect capacity with the same helper (refuse when full). Existing +1 rows with `{}` are handled by the helper rule in step 1 — no data backfill.
4. Ticket card / PDF for a +1: show "General · 1" (or "+1 for {artist}") instead of "—".
5. e2e: if an existing spec covers GA booking counts or +1 (grep `plus-one`, `spots left`, `availableSeats` in `e2e/`), extend it; don't add fixtures.

## Finish
Status file: pushed head, before/after (91 vs 99 case), every call site switched, decision on availableSeats. Human check (Hitesh): Why Laugh Show -001 shows 91 left; +1 ticket shows a seat; a booking that would exceed capacity incl. +1s is refused.
