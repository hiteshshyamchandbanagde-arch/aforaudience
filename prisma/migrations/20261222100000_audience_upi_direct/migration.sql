-- GEN-2612-022 (22 Dec 2026): audience "Pay by UPI (you confirm)".
-- Additive only: one enum value + three nullable Booking columns. No new
-- table (so no RLS change). Organiser UPI ID reuses Organiser."upiId".
ALTER TYPE "EventPaymentMode" ADD VALUE IF NOT EXISTS 'UPI_DIRECT';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "upiPaidMarkedAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "upiUtr" TEXT;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "upiConfirmedAt" TIMESTAMP(3);
