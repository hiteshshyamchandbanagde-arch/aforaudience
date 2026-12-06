// Load test step 2a (29 Nov 2026) - allowed exception 2: the load-test
// admin can't sign up organically, so it is upserted once here (guarded,
// idempotent). Nothing else is ever seeded by the runner.
//   LOADTEST_BASE_URL=... DATABASE_URL=... LOADTEST_PASSWORD=... npx tsx scripts/loadtest/seed-admin.ts
import "dotenv/config"
import bcrypt from "bcryptjs"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { assertLoadTestTarget } from "./guards"
import { LOADTEST_ADMIN_EMAIL } from "./identity"

export const LOADTEST_ADMIN_USERNAME = "lt_admin"

export async function ensureLoadTestAdmin(databaseUrl: string, password: string): Promise<"created" | "updated"> {
  const pool = new Pool({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false }, max: 2 })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool, { disposeExternalPool: false }) })
  try {
    const hash = await bcrypt.hash(password, 12)
    const existing = await prisma.user.findUnique({ where: { email: LOADTEST_ADMIN_EMAIL }, select: { id: true } })
    // Only ever touches this one row, keyed by its fixed load-test email.
    await prisma.user.upsert({
      where: { email: LOADTEST_ADMIN_EMAIL },
      create: {
        name: LOADTEST_ADMIN_USERNAME,
        displayName: "Load Test Admin",
        email: LOADTEST_ADMIN_EMAIL,
        password: hash,
        role: "ADMIN",
        isVerified: true,
        isApproved: true,
      },
      update: { password: hash, role: "ADMIN", isVerified: true, isApproved: true, isSuspended: false, lockedUntil: null, failedLoginAttempts: 0 },
    })
    return existing ? "updated" : "created"
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

if (process.argv[1]?.endsWith("seed-admin.ts")) {
  assertLoadTestTarget({ LOADTEST_BASE_URL: process.env.LOADTEST_BASE_URL, DATABASE_URL: process.env.DATABASE_URL })
  const pw = process.env.LOADTEST_PASSWORD
  if (!pw || pw.length < 8) throw new Error("LOADTEST_PASSWORD (>= 8 chars) is required")
  ensureLoadTestAdmin(process.env.DATABASE_URL as string, pw).then((r) => console.log(`[loadtest] admin ${r}`))
}
