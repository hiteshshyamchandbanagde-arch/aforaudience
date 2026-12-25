-- Batch 4 (25 Dec 2026). Additive only.
-- Event.autoCancelledAt: set when the system (not the organiser) cancelled.
-- Performance.agreedStartAt / agreedCity: what the artist agreed to.
-- ArtistOverlapRequest: the already-booked organiser approves an artist's
-- overlapping show; leaveAt / arriveAt are shown to both organisers.
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "autoCancelledAt" TIMESTAMP(3);
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "agreedStartAt" TIMESTAMP(3);
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "agreedCity" TEXT;

CREATE TABLE IF NOT EXISTS "ArtistOverlapRequest" (
    "id" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "newEventId" TEXT NOT NULL,
    "blockingEventId" TEXT NOT NULL,
    "blockingPerformanceId" TEXT NOT NULL,
    "leaveAt" TIMESTAMP(3) NOT NULL,
    "arriveAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "noAnswerPushAt" TIMESTAMP(3),
    CONSTRAINT "ArtistOverlapRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ArtistOverlapRequest_newEventId_artistId_idx" ON "ArtistOverlapRequest"("newEventId", "artistId");
CREATE INDEX IF NOT EXISTS "ArtistOverlapRequest_blockingEventId_status_idx" ON "ArtistOverlapRequest"("blockingEventId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "ArtistOverlapRequest_one_pending_key" ON "ArtistOverlapRequest"("newEventId", "blockingPerformanceId") WHERE "status" = 'PENDING';
DO $$ BEGIN
  ALTER TABLE "ArtistOverlapRequest" ADD CONSTRAINT "ArtistOverlapRequest_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "Artist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ArtistOverlapRequest" ADD CONSTRAINT "ArtistOverlapRequest_newEventId_fkey" FOREIGN KEY ("newEventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ArtistOverlapRequest" ADD CONSTRAINT "ArtistOverlapRequest_blockingEventId_fkey" FOREIGN KEY ("blockingEventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ArtistOverlapRequest" ADD CONSTRAINT "ArtistOverlapRequest_blockingPerformanceId_fkey" FOREIGN KEY ("blockingPerformanceId") REFERENCES "Performance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "ArtistOverlapRequest" ENABLE ROW LEVEL SECURITY;
