-- FIX-1 B (24 Dec 2026) - when the event's date, time or city last changed
-- enough to open the holders' full-refund offer. Null = never changed late.
-- The offer used Event.updatedAt, so any unrelated save (a photo, an admin
-- note) inside the last 24 h reopened a closed offer. Additive, nullable.
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "scheduleChangedAt" TIMESTAMP(3);
