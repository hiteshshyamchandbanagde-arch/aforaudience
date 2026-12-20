-- BUG-2612-018 part A (20 Dec 2026): a signed-in user adding a phone sends a
-- PHONE_ADD code (src/lib/otp.ts OtpPurpose). QA's "Otp" carried an
-- out-of-band CHECK "Otp_purpose_check" allowing only LOGIN/SIGNUP_VERIFY,
-- so every PHONE_ADD insert failed (#835 e2e). Define the constraint here,
-- replay-safe (absent on a fresh DB), with all three purposes. Existing rows
-- are LOGIN/SIGNUP_VERIFY only, so they all pass.
ALTER TABLE "Otp" DROP CONSTRAINT IF EXISTS "Otp_purpose_check";
ALTER TABLE "Otp" ADD CONSTRAINT "Otp_purpose_check" CHECK (purpose IN ('LOGIN', 'SIGNUP_VERIFY', 'PHONE_ADD'));
