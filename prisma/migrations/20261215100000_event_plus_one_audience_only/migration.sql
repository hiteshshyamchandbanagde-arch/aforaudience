-- BUG-2612-017 (Hitesh, 15 Dec 2026): organiser switch per event. When true,
-- nobody with an Artist profile can be a +1 for that event (audience only).
-- Additive, default OFF.
ALTER TABLE "Event" ADD COLUMN "plusOneAudienceOnly" BOOLEAN NOT NULL DEFAULT false;
