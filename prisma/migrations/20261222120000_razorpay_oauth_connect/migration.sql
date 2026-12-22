-- R1 / GEN-2612-014 (22 Dec 2026): organiser "Connect Razorpay" (OAuth,
-- Platform Partner). Additive only: one new table. RLS enabled (RLS rule;
-- no policies - the app reaches it through Prisma as owner).
CREATE TABLE IF NOT EXISTS "OrganiserRazorpayConnection" (
    "id" TEXT NOT NULL,
    "organiserId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "razorpayAccountId" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "refreshTokenEnc" TEXT,
    "publicToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrganiserRazorpayConnection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "OrganiserRazorpayConnection_organiserId_mode_key" ON "OrganiserRazorpayConnection"("organiserId", "mode");
ALTER TABLE "OrganiserRazorpayConnection" ADD CONSTRAINT "OrganiserRazorpayConnection_organiserId_fkey" FOREIGN KEY ("organiserId") REFERENCES "Organiser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrganiserRazorpayConnection" ENABLE ROW LEVEL SECURITY;
