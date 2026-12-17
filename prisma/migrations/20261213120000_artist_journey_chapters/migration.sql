ALTER TABLE "Artist"
  ADD COLUMN "journeyChapters" JSONB,
  ADD COLUMN "journeyLanguage" TEXT,
  ADD COLUMN "journeyVisibility" TEXT NOT NULL DEFAULT 'PUBLIC',
  ADD COLUMN "journeyPublishedAt" TIMESTAMP(3),
  ADD COLUMN "journeyUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "journeyTermsVersion" TEXT;
ALTER TABLE "PlatformSettings"
  ADD COLUMN "journeyChaptersEnabled" BOOLEAN NOT NULL DEFAULT false;
