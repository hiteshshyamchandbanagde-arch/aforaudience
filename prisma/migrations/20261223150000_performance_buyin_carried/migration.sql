ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "buyInCarriedFromId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Performance_buyInCarriedFromId_key" ON "Performance"("buyInCarriedFromId");
