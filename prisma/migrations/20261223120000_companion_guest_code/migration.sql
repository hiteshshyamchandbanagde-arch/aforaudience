ALTER TABLE "CompanionTag" ADD COLUMN IF NOT EXISTS "guestCode" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "CompanionTag_guestCode_key" ON "CompanionTag"("guestCode");
