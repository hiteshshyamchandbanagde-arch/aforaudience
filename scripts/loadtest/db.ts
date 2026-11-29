// Load test step 2a (29 Nov 2026) - the runner's only DB access. Built only
// after assertLoadTestTarget() has passed (run.ts). Two allowed exceptions
// to "HTTP only" (dispatch cc-prompt-loadtest-2a-accounts.md):
//   1. read-only SELECTs for an account's EmailVerificationToken (and the
//      PlatformSettings.smsOtpEnabled pre-check; never written);
//   2. the idempotent load-test admin upsert in seed-admin.ts.
import { Pool } from "pg"

export class LtDb {
  private pool: Pool
  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false }, max: 3 })
  }
  async smsOtpEnabled(): Promise<boolean | null> {
    const r = await this.pool.query(`SELECT "smsOtpEnabled" FROM "PlatformSettings" WHERE id = 'singleton'`)
    return r.rows.length ? Boolean(r.rows[0].smsOtpEnabled) : null
  }
  /** Read-only: the newest verification token row for a user, if any. */
  async emailToken(userId: string): Promise<{ createdAt: Date; usedAt: Date | null } | null> {
    const r = await this.pool.query(
      `SELECT "createdAt", "usedAt" FROM "EmailVerificationToken" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 1`,
      [userId],
    )
    return r.rows[0] ?? null
  }
  /** Read-only: resolves an email to a user id (resume path, register already done). */
  async userIdByEmail(email: string): Promise<string | null> {
    const r = await this.pool.query(`SELECT id FROM "User" WHERE email = $1`, [email])
    return r.rows[0]?.id ?? null
  }
  async close() {
    await this.pool.end()
  }
}
