-- R4 / GEN-2612-025 (22 Dec 2026): artists "Connect Razorpay" (reuse R1's
-- table) and artist payments "Pay online" (buy-in: artist -> organiser's
-- account; fee: organiser -> artist's account) on the lineup row
-- (Performance). Additive only. No new table; RLS stays enabled on
-- "OrganiserRazorpayConnection".
--   OrganiserRazorpayConnection.artistId -> new, unique per mode, FK Artist (cascade)
--   Performance.online*                  -> new nullable columns for the online payment
--   Performance.onlineRefund*            -> owed-refund columns (R2-fix shape: FAILED + hourly retry)
ALTER TABLE "OrganiserRazorpayConnection" ADD COLUMN IF NOT EXISTS "artistId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "OrganiserRazorpayConnection_artistId_mode_key" ON "OrganiserRazorpayConnection"("artistId", "mode");
ALTER TABLE "OrganiserRazorpayConnection" ADD CONSTRAINT "OrganiserRazorpayConnection_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "Artist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganiserRazorpayConnection" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineOrderId" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlinePaymentId" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineAccountId" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineAmountPaise" INTEGER;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlinePaidAt" TIMESTAMP(3);
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundStatus" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundId" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundedPaise" INTEGER;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundOwedPaise" INTEGER;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundLastError" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundLastTriedAt" TIMESTAMP(3);
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundReason" TEXT;
ALTER TABLE "Performance" ADD COLUMN IF NOT EXISTS "onlineRefundProcessedId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Performance_onlineOrderId_key" ON "Performance"("onlineOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "Performance_onlinePaymentId_key" ON "Performance"("onlinePaymentId");
CREATE INDEX IF NOT EXISTS "Performance_onlineRefundStatus_onlineRefundLastTriedAt_idx" ON "Performance"("onlineRefundStatus", "onlineRefundLastTriedAt");
