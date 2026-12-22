-- R3 / GEN-2612-024 (22 Dec 2026): venue owners "Connect Razorpay" (reuse
-- R1's table) and venue bookings "Pay online" into the owner's account.
-- Additive only. RLS stays enabled on "OrganiserRazorpayConnection" (no new table).
--   OrganiserRazorpayConnection.organiserId  -> nullable (a row is an organiser's OR a venue owner's)
--   OrganiserRazorpayConnection.venueOwnerId -> new, unique per mode, FK VenueOwner (cascade)
--   VenueBooking.online*                     -> new nullable columns for the online payment + refund
ALTER TABLE "OrganiserRazorpayConnection" ALTER COLUMN "organiserId" DROP NOT NULL;
ALTER TABLE "OrganiserRazorpayConnection" ADD COLUMN IF NOT EXISTS "venueOwnerId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "OrganiserRazorpayConnection_venueOwnerId_mode_key" ON "OrganiserRazorpayConnection"("venueOwnerId", "mode");
ALTER TABLE "OrganiserRazorpayConnection" ADD CONSTRAINT "OrganiserRazorpayConnection_venueOwnerId_fkey" FOREIGN KEY ("venueOwnerId") REFERENCES "VenueOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganiserRazorpayConnection" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineOrderId" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlinePaymentId" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineAccountId" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineAmountPaise" INTEGER;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlinePaidAt" TIMESTAMP(3);
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundStatus" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundId" TEXT;
ALTER TABLE "VenueBooking" ADD COLUMN IF NOT EXISTS "onlineRefundedPaise" INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS "VenueBooking_onlineOrderId_key" ON "VenueBooking"("onlineOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "VenueBooking_onlinePaymentId_key" ON "VenueBooking"("onlinePaymentId");
