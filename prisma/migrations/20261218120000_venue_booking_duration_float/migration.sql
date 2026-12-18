-- BUG-2610-005 (18 Dec 2026): venue hire is billed in half-hours, so store
-- the exact billed hours (e.g. 2.5). Int -> DOUBLE PRECISION keeps existing
-- whole-hour values exact; no backfill.
ALTER TABLE "VenueBookingRequest" ALTER COLUMN "durationHours" TYPE DOUBLE PRECISION;
ALTER TABLE "VenueBooking" ALTER COLUMN "durationHours" TYPE DOUBLE PRECISION;
