-- GEN-2612-023 (Hitesh, 22 Dec 2026): the venue owner sets how long the
-- organiser has to pay after a request is accepted (was hard-coded 48 h).
-- Additive only: a new enum and a NOT NULL column with a default, so every
-- existing venue keeps today's 48-hour behaviour. No new table (RLS n/a).
CREATE TYPE "VenuePaymentDeadline" AS ENUM ('HOURS_24', 'HOURS_48', 'DAYS_7', 'EVENT_DAY');
ALTER TABLE "Venue" ADD COLUMN "paymentDeadline" "VenuePaymentDeadline" NOT NULL DEFAULT 'HOURS_48';
