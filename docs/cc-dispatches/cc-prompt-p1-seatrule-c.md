# CC dispatch: BUG-2612-010 seat rule (Hitesh decision 14 Dec) — builds on batch B

> **New branch `fix/seat-rule-c` off `origin/fix/p1-occupancy-b`** (NOT qa — it needs B's occupancy helper). If that branch doesn't exist or B's status says it failed, stop and say so in the status file. Small commits; every commit except the last ends `[wip]`; one dictionary file per commit. 60-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit`. No local Playwright. No schema migration. Do not touch QA DB data.

## Hitesh's rule (14 Dec, verbatim intent)
1. "+1 should be counted under seating capacity" — done in B; keep it.
2. "Max ticket must cover +1" — `Event.maxSeatsPerBooking` (e.g. 4) becomes a **per-person, per-event** cap. A person's total = seats on all their CONFIRMED / unexpired-PENDING bookings for the event, where a +1 pledge counts as **1 seat** (the supporter's own seat). Example: Bandu pledged +1 for Poonam (1 seat) → he can reserve at most 3 more.
3. "Single ticket if +1 books seats for others" — one person = **one ticket per event** (for pay-at-entry and free events): extra seats are **added to their existing booking** (same booking id + ticket code, re-issued PDF/email), not a second booking.

## Build
- Pure helper (in `src/lib/event-occupancy.ts` or new `src/lib/seat-rule.ts`): `personSeatsHeld(userId, bookings, plusOnes)` and `remainingForPerson(event, held)`. Self-test `scripts/seat-rule.test.ts` (must fail on origin/qa): +1 only → held 1, remaining 3; 4 seats + later +1 → held 4 (pledge on an existing booking adds no seat), remaining 0; cancelled ignored; cap 4 → 5th seat refused.
- `POST /api/bookings`: refuse when `held + requested > maxSeatsPerBooking` with a clear message ("You already hold {n} seat(s) for this show — you can add up to {m} more."). For PAY_AT_ENTRY and free events, if the user already has a CONFIRMED booking for the event, **increment that booking's seats/amount** instead of creating a new one (keep the PAY_AT_ENTRY cap + capacity check from B, all inside the existing transaction), then re-deliver the ticket (`ticket-delivery`) so PDF/email show the new total. Paid ONLINE bookings: keep separate bookings (payment is per booking) but still enforce the per-person cap — note this in status.
- `src/lib/plus-one.ts`: pledging when the user already holds a booking → attach to it, no extra seat (already reuses — confirm and test); pledging with no booking → 1-seat booking (from B); pledging when the person is already at the cap is still allowed only if it adds no seat.
- Seat picker (`src/app/(public)/events/[id]/seats/SeatSelectionClientPage.tsx`): max selectable = remaining for this person; show "You already hold {n} — up to {m} more" when n > 0. New keys in en + 11 locales.
- "You're going" / tickets page after an add: one ticket card with the new quantity.

## Finish
Status file: pushed head, before/after, cases covered. Human check (Hitesh): as a fresh audience user, pledge +1 for an artist → booking picker allows 3 → book 3 → one ticket "General × 4"; try to add more → refused with the message; capacity/sales count 4.
