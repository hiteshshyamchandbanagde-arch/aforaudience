-- Batch 3 item 2 (23 Dec 2026) - pay at the door: unpaid seats are released
-- 30 minutes before the start (src/lib/door-release.ts). Additive only.
-- Booking.doorReleasedAt: when the seats went back on sale (null = not).
-- Event.doorReleaseExtraMin: 0, or 15 after the organiser's one "Wait 15
-- more minutes" on the door screen.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "doorReleasedAt" TIMESTAMP(3);
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "doorReleaseExtraMin" INTEGER NOT NULL DEFAULT 0;
