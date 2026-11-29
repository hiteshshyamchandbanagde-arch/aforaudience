// Load test step 2a (29 Nov 2026) - one account's organic journey, through
// the same endpoints (and payloads) the website's own forms send:
//   register          POST /api/auth/register        RegisterForm -> register-core.ts fields
//   email-token       DB SELECT EmailVerificationToken (allowed exception 1, read-only)
//   verify-email      BLOCKED by design: see VERIFY_BLOCKED_REASON
//   signin            GET /api/auth/csrf + POST /api/auth/callback/credentials (login form, next-auth)
//   profile           PATCH /api/users/me {displayName}           profile/page.tsx saveDisplayName
//   location          POST /api/user/location {city,lat,lng,country} LocationChip.tsx pick
//   apply             artist:    POST /api/artists/apply {genre[]}  profile/page.tsx (GenrePicker)
//                     organiser: POST /api/organisers/apply {orgName} profile/page.tsx
//                     venue:     POST /api/venue-owners/apply (no body) profile/page.tsx
//   artist-profile    PATCH /api/artists/me {bio, genre}           dashboard/artist/edit/page.tsx save
//   approval          admin GET + PATCH /api/admin/approvals {type,id,action:'approve'} (admin dashboard)
//                     artists: none - an Artist profile is live on apply (artists/apply/route.ts)
//   photo             POST /api/upload/avatar (multipart 'file') + PATCH /api/users/me {avatar}
//                     dashboard/artist/edit/page.tsx; first PHOTO_LIMIT accounts per role only
//   done              PASS when every required step passed (resume key)
import { Client, type HttpResult } from "./http"
import type { Identity } from "./identity"
import type { LtDb } from "./db"
import type { StepResult, StepStatus } from "./results"

export const PHOTO_LIMIT = 20
export const VERIFY_BLOCKED_REASON =
  "raw verify token is not stored (EmailVerificationToken keeps only its sha256 hash, src/lib/tokens.ts), so a read-only SELECT cannot rebuild the emailed link; needs chat decision"

// A 1x1 PNG: the one shared small test image (Blob cost stays tiny).
const TEST_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

export interface JourneyCtx {
  runId: string
  baseUrl: string
  password: string
  bypassSecret?: string
  db: LtDb
  admin: Client | null
  resume: boolean
  record(r: StepResult): void
}

const ENDPOINT_TYPE = { organiser: "organiser", venue: "venueOwner" } as const

export async function runJourney(id: Identity, ctx: JourneyCtx): Promise<boolean> {
  const c = new Client(ctx.baseUrl, ctx.bypassSecret)
  let ok = true
  const rec = (step: string, status: StepStatus, res: Partial<HttpResult> & { endpoint?: string; note?: string } = {}) => {
    ctx.record({
      runId: ctx.runId,
      account: id.key,
      role: id.role,
      step,
      status,
      httpStatus: res.status ?? null,
      ms: res.ms ?? 0,
      error: status === "PASS" || status === "SKIPPED" ? null : (res.error ?? null),
      endpoint: res.endpoint,
      retried: res.retried || undefined,
      note: res.note,
    })
    if (status === "FAIL" || status === "BLOCKED") ok = false
  }
  const http = async (step: string, method: string, path: string, opts: Parameters<Client["request"]>[2] = {}, allow?: (r: HttpResult) => string | null) => {
    const r = await c.request(method, path, opts)
    const endpoint = `${method} ${path.split("?")[0]}`
    const pass = r.status !== null && r.status >= 200 && r.status < 300
    const skipNote = !pass && allow ? allow(r) : null
    rec(step, pass ? "PASS" : skipNote ? "SKIPPED" : "FAIL", { ...r, endpoint, note: skipNote ?? undefined })
    return { r, pass: pass || !!skipNote }
  }

  // a. register (no phone: the run assumes SMS OTP off)
  const t0 = Date.now()
  const reg = await http(
    "register",
    "POST",
    "/api/auth/register",
    { json: { username: id.username, email: id.email, password: ctx.password, fullName: id.fullName, intendedRole: id.role === "audience" ? undefined : id.role } },
    (r) => (ctx.resume && r.json?.code === "EMAIL_TAKEN" ? "exists (resume)" : null),
  )
  if (!reg.pass) return finish(false)
  if (reg.r.status === 201 && reg.r.json?.signInDirectly !== true) {
    rec("sms-otp", "BLOCKED", { error: "BLOCKED_SMS_ON: register asked for OTP" })
    return finish(false)
  }
  const userId = typeof reg.r.json?.userId === "string" ? reg.r.json.userId : await ctx.db.userIdByEmail(id.email)

  // b. email verification (allowed exception 1: read-only)
  if (userId && reg.r.status === 201) {
    let tok = null
    for (let i = 0; i < 20 && !tok; i++) {
      tok = await ctx.db.emailToken(userId)
      if (!tok) await new Promise((r) => setTimeout(r, 500))
    }
    rec("email-token", tok ? "PASS" : "FAIL", { ms: Date.now() - t0, error: tok ? null : "no EmailVerificationToken row within 10s", note: "ms = register start -> token row seen" })
    // A known design block, not an account failure (email confirmation is
    // non-blocking in the app), so it does not fail the account's "done".
    const before = ok
    rec("verify-email", "BLOCKED", { error: VERIFY_BLOCKED_REASON, endpoint: "POST /api/auth/verify-email" })
    ok = before
  }

  // c. sign in + profile basics
  const s = await c.signIn(id.email, ctx.password)
  rec("signin", s.error ? "FAIL" : "PASS", { ...s, endpoint: "POST /api/auth/callback/credentials" })
  if (s.error) return finish(false)
  await http("profile", "PATCH", "/api/users/me", { json: { displayName: id.fullName } })
  await http("location", "POST", "/api/user/location", { json: { city: id.city, lat: null, lng: null, country: "IN" } })

  // d. role application
  const already = (r: HttpResult) => (ctx.resume && /already have/i.test(r.error ?? "") ? "already applied (resume)" : null)
  if (id.role === "artist") {
    const a = await http("apply", "POST", "/api/artists/apply", { json: { genre: id.genres } }, already)
    if (a.pass) await http("artist-profile", "PATCH", "/api/artists/me", { json: { bio: id.bio, genre: id.genres } })
    rec("approval", "SKIPPED", { note: "artists are live on apply" })
  } else if (id.role === "organiser" || id.role === "venue") {
    const path = id.role === "organiser" ? "/api/organisers/apply" : "/api/venue-owners/apply"
    const a = await http("apply", "POST", path, id.role === "organiser" ? { json: { orgName: id.orgName } } : {}, already)
    if (a.pass) await approve(id, ctx, rec)
  }

  // f. photo: real upload for the first PHOTO_LIMIT accounts per role only
  if (id.n <= PHOTO_LIMIT) {
    const fd = new FormData()
    fd.append("file", new Blob([TEST_PNG], { type: "image/png" }), `lt-${id.role}.png`)
    const up = await http("photo", "POST", "/api/upload/avatar", { body: fd })
    const url = up.r.json?.url
    if (up.pass && typeof url === "string") await http("photo-save", "PATCH", "/api/users/me", { json: { avatar: url } })
  } else rec("photo", "SKIPPED", { note: "skipped-by-design" })

  return finish(ok)

  function finish(passed: boolean) {
    rec("done", passed ? "PASS" : "FAIL", { error: passed ? null : "one or more steps failed" })
    return passed
  }
}

async function approve(id: Identity, ctx: JourneyCtx, rec: (step: string, status: StepStatus, res?: Partial<HttpResult> & { endpoint?: string; note?: string }) => void) {
  if (!ctx.admin) return rec("approval", "BLOCKED", { error: "no admin session" })
  const type = ENDPOINT_TYPE[id.role as "organiser" | "venue"]
  const list = await ctx.admin.request("GET", "/api/admin/approvals")
  if (list.status !== 200) return rec("approval-list", "FAIL", { ...list, endpoint: "GET /api/admin/approvals" })
  rec("approval-list", "PASS", { ...list, endpoint: "GET /api/admin/approvals" })
  type Pending = { id: string; user?: { email?: string } }
  const raw = type === "organiser" ? list.json?.organisers : list.json?.venueOwners
  const rows = (Array.isArray(raw) ? raw : []) as Pending[]
  const pending = rows.find((r) => r?.user?.email === id.email)
  if (!pending) return rec("approval", ctx.resume ? "SKIPPED" : "FAIL", { error: "application not in pending list", note: ctx.resume ? "not pending (resume)" : undefined })
  const r = await ctx.admin.request("PATCH", "/api/admin/approvals", { json: { type, id: pending.id, action: "approve" } })
  rec("approval", r.status === 200 ? "PASS" : "FAIL", { ...r, endpoint: "PATCH /api/admin/approvals" })
}
