-- R2 fix (22 Dec 2026): Razorpay OAuth refunds that fail (e.g. the connected
-- account's balance is below the refund) are kept as an owed refund and
-- retried hourly instead of being dropped. Additive only: nullable /
-- defaulted columns on "Payment" (tickets) and "VenueBooking" (venue hire,
-- online* prefix). No new table. refundStatus / onlineRefundStatus gain the
-- value FAILED (text column, no enum change).
--   refundOwedPaise    - amount owed to the buyer / organiser (paise)
--   refundAttempts     - Razorpay refund attempts so far (cron stops at 72)
--   refundLastError    - last Razorpay error (code / description / field / reason), no tokens
--   refundLastTriedAt  - when the last attempt ran (retry >= 60 min later)
--   refundReason       - event_cancelled | buyer_cancelled | owner_cancelled
--   refundProcessedId  - last refund id applied from refund.processed (webhook idempotency)
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundOwedPaise" INTEGER;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundLastError" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundLastTriedAt" TIMESTAMP(3);
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundReason" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundProcessedId" TEXT;
CREATE INDEX IF NOT EXISTS "Payment_refundStatus_refundLastTriedAt_idx" ON "Payment"("refundStatus", "refundLastTriedAt");

ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundOwedPaise" INTEGER;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundLastError" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundLastTriedAt" TIMESTAMP(3);
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundReason" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundProcessedId" TEXT;
CREATE INDEX IF NOT EXISTS "VenueBooking_onlineRefundStatus_onlineRefundLastTriedAt_idx" ON "VenueBooking"("onlineRefundStatus", "onlineRefundLastTriedAt");
