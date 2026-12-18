# CC dispatch: BUG-2610-005, venue booking hours stored as whole hours (18 Dec)

> **New branch `fix/bug-2610-005-venue-hours` off `origin/qa`.** Small commits; every commit except the last ends `[wip]`. 45-min limit. **Commit nothing named cc-autopilot-status.md.** **Do not edit `.github/workflows/*`.** Run only the self-tests you add/touch + `npx tsc --noEmit` + `node scripts/check-design-tokens.js` + `npx --yes tsx@^4.23.1 scripts/migration-replay.test.ts` if it runs without a DB. No local Playwright. **Do not apply the migration to any database** (chat applies it to QA). Read `docs/design.md` first. If origin/qa moves, rebase, never merge.

## Problem
Venue hire is billed in half-hours, but `VenueBooking.durationHours` (Int, schema ~L1177) and `VenueBookingRequest.durationHours` (Int?, ~L1367) store whole hours, so `wholeBilledHours()` (`src/lib/venue-billing.ts`) records 2.5 h as 3. Money is not affected (the amount carries the exact price); display/reporting only.

## Decisions (chat, delegated by Hitesh 18 Dec; do not ask)
- Change both columns to `DOUBLE PRECISION` (Prisma `Float` / `Float?`). Additive-safe: existing integer values stay exact. No backfill of old rows (their true half-hour value is not recoverable).
- Migration file `prisma/migrations/20261218120000_venue_booking_duration_float/migration.sql`: two `ALTER TABLE ... ALTER COLUMN "durationHours" TYPE DOUBLE PRECISION;` statements only.
- Store the exact billed hours (e.g. 2.5) at every write site; remove or stop using `wholeBilledHours()` for storage (keep the function only if something else still needs it).
- Display: hours shown as "2.5 hr" / "3 hr" (no trailing ".0"); use one small formatter (e.g. `formatHours()` in venue-billing.ts) at every display site (grep `durationHours` in `src/app` and dictionaries' templates). Translations: only touch a dictionary if a template needs a change (one file per commit).

## Tests
- Self-test in `scripts/venue-billing.test.ts` (extend): 2.5 h booking stores 2.5 (fails on origin/qa where it becomes 3); `formatHours(2.5) === '2.5'`, `formatHours(3) === '3'`.
- Extend an existing venue-request e2e spec only if one already creates a half-hour booking; otherwise unit tests are enough (state so in the status file).

## Finish
Status file: pushed head, migration file path, before/after, files touched. Human check (Hitesh): request a 2.5-hour venue booking on QA → venue owner sees "2.5 hr".
