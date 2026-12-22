-- R2 / GEN-2612-014 part 2 (22 Dec 2026): ticket payments into the
-- organiser's connected Razorpay account (OAuth) + AforAudience buyer fee.
-- Additive only: nullable / defaulted columns on "Payment". No new table.
--   razorpayAccountId  - organiser account the order lives on (null = platform account, old path)
--   platformFeePaise   - buyer fee charged in this order (paise)
--   platformFeeDue     - fee still owed to AforAudience (split OFF), 0 when transferred at capture
--   platformFeeSplit   - true when the fee was transferred to the platform linked account
--   refundStatus       - null | PENDING | PROCESSED (OAuth refunds)
--   refundedPaise      - amount refunded on Razorpay (paise)
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "razorpayAccountId" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "platformFeePaise" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "platformFeeDue" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "platformFeeSplit" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundStatus" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "refundedPaise" INTEGER;
