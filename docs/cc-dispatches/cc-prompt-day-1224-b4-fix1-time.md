# CC dispatch: 24 Dec, refund rules FIX-1 - show start in India time, and a refund offer that must stay closed

> Branch **`fix/refund-rules-1223`** (head dcab4a28). **Two parts, one after the other, small commits**; push after each. Commits end `[wip]` except the LAST one of the run. No PR, no merge, no workflow edits. One new additive migration (part B): create the file, do NOT run it against any database; chat applies it on QA after review.
> A full e2e run is using the QA fixtures: **run no spec that writes QA data.** Self-tests, tsc and lint only; list the specs still to run.

## Part A - the show's start instant is read in India time
`eventStartInstant` (`src/lib/refund-policy.ts`) uses `setHours`, i.e. the time zone of the machine. Proven by chat: under `TZ=UTC` a show on 30 Jan at 18:00 becomes 18:00Z, so `scheduleLabel` prints "30 Jan, 11:30 PM" and every cutoff (24 h, 7 days, 14 days, "show has started") is 5.5 h late. Under `TZ=Asia/Kolkata` it is right.

1. `src/lib/application-status.ts` already has a correct version: `eventStartsAt` (India-time day + `+05:30`). Make ONE shared helper from it, and let `eventStartInstant` and `eventStartsAt` both use it. Keep the exported names.
2. Move the other server-side copies of the same `setHours(h, m)` pattern to it: `api/bookings/route.ts`, `api/events/route.ts`, `api/performances/[id]/cancel/route.ts`, `api/reviews/route.ts`, `lib/eventTime.ts` (end time incl. past midnight), `lib/pay-at-entry.ts`, `lib/messaging.ts`, `lib/live-cities.ts`, `(public)/events/[id]/page.tsx`, `rate/page.tsx`, `(public)/events/page.tsx`, `organisers/[id]/page.tsx`. Then the client copies: `ArtistProfileClientPage`, `EventDetailClientPage`, `SeatSelectionClientPage`, `dashboard/artist/page.tsx`. Leave `setHours(0, 0, 0, 0)` day starts alone, but list any that look wrong under UTC.
3. Check how `Event.date` is stored (UTC midnight, or with the time inside?) and that old rows of both shapes give the right India day. Say what you found.
4. Regression tests, failing on `origin/qa`: run the self-tests under `TZ=UTC`, `TZ=Asia/Kolkata` and `TZ=America/New_York` with the same results. Cover: 18:00 reads 6:00 PM; 00:30 and 23:45 shows; end past midnight; 24 h / 7 day / 14 day boundaries; the push text of a changed show. Change an old expectation only where it had the wrong time baked in, and list each one.

## Part B - an unrelated edit must not reopen a closed refund offer
`holderRefundOffer` passes `Event.updatedAt` as the time of the change. Proven: an offer that closed 24 h before the show opens again when anything on the event is saved inside the last 24 h (a photo, an admin note).

1. New nullable column `Event.scheduleChangedAt` (migration `20261224100000_event_schedule_changed_at`). Set it only when the date, time or city really changes enough to open the offer: the event edit, and the venue change to another city. Same transaction as the change.
2. The offer uses it instead of `updatedAt`. Null = never changed late: normal 24 h cutoff.
3. Tests: photo edit inside 24 h keeps the offer closed; a real late change opens it until the start; a push-only move (< 30 min) does not set the column.

Status file: head; per part what changed; how Event.date is stored; tests with before/after; expectations changed; specs not run; anything left.
