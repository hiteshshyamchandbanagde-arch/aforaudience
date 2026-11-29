// Load test step 2a (29 Nov 2026) - deterministic identities for the organic
// account runner. Pure module: the same (role, n) always gives the same
// name/city/genres, whatever the runId, so runs are reproducible.
//
// Usernames must pass USERNAME_RE (3-20 chars, [A-Za-z0-9_]), so roles use
// 3-letter codes: lt_aud_10000_ab12c is 18 chars at the largest n.

export const LOADTEST_EMAIL_DOMAIN = "loadtest.aforaudience.qa"
export const LOADTEST_ADMIN_EMAIL = `lt-admin@${LOADTEST_EMAIL_DOMAIN}`

export type LtRole = "artist" | "venue" | "organiser" | "audience"
export const ROLE_CODE: Record<LtRole, string> = { artist: "art", venue: "ven", organiser: "org", audience: "aud" }
/** scale 1.0 counts (Hitesh, 28 Nov). */
export const FULL_COUNTS: Record<LtRole, number> = { artist: 1000, venue: 100, organiser: 100, audience: 10000 }

export function countsForScale(scale: number, roles: LtRole[]): Record<LtRole, number> {
  if (!(scale > 0) || scale > 1) throw new Error(`--scale must be in (0, 1], got ${scale}`)
  const out = { artist: 0, venue: 0, organiser: 0, audience: 0 }
  for (const r of roles) out[r] = Math.max(1, Math.round(FULL_COUNTS[r] * scale))
  return out
}

/** Short, URL/username-safe, unique-per-run id: 5 base36 chars. */
export function newRunId(now = Date.now(), rand = Math.random): string {
  const t = (now % 36 ** 3).toString(36).padStart(3, "0")
  const r = Math.floor(rand() * 36 ** 2).toString(36).padStart(2, "0")
  return (t + r).slice(0, 5)
}
export const RUN_ID_RE = /^[a-z0-9]{5}$/

// mulberry32 seeded from an FNV-1a hash of the key.
function seedFrom(key: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
export function rng(key: string): () => number {
  let a = seedFrom(key)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]

const FIRST = ["Aarav", "Vihaan", "Aditya", "Arjun", "Sai", "Reyansh", "Ishaan", "Kabir", "Rohan", "Siddharth", "Omkar", "Tejas", "Ananya", "Diya", "Saanvi", "Aanya", "Isha", "Kavya", "Meera", "Priya", "Riya", "Sneha", "Pooja", "Shruti", "Neha", "Gauri", "Mrunal", "Tanvi"] as const
const LAST = ["Kulkarni", "Deshpande", "Joshi", "Patil", "Pawar", "Jadhav", "Shinde", "Gokhale", "Sharma", "Verma", "Iyer", "Nair", "Reddy", "Rao", "Gupta", "Mehta", "Shah", "Desai", "Chavan", "Bhosale", "Menon", "Kapoor"] as const
// Pune-heavy: half of all accounts, the rest split across the other metros.
const CITIES = [
  { city: "Pune", weight: 50 },
  { city: "Mumbai", weight: 15 },
  { city: "Bengaluru", weight: 12 },
  { city: "Delhi", weight: 12 },
  { city: "Hyderabad", weight: 11 },
] as const
const GENRES = ["Stand-up Comedy", "Poetry", "Storytelling", "Music", "Acoustic", "Indie", "Classical", "Open Mic", "Theatre", "Improv"] as const
const ORG_SUFFIX = ["Collective", "Events", "Live", "Studio", "Productions", "Circle"] as const

export interface Identity {
  role: LtRole
  n: number
  key: string // stable account key in results: <role>-<n>
  email: string
  username: string
  fullName: string
  city: string
  genres: string[] // artists only
  bio: string // artists only
  orgName: string // organisers only
}

export function identityFor(role: LtRole, n: number, runId: string): Identity {
  if (!RUN_ID_RE.test(runId)) throw new Error(`bad runId ${runId}`)
  if (!Number.isInteger(n) || n < 1 || n > 99999) throw new Error(`bad n ${n}`)
  const r = rng(`${role}:${n}`)
  const fullName = `${pick(r, FIRST)} ${pick(r, LAST)}`
  let roll = r() * 100
  let city: string = CITIES[0].city
  for (const c of CITIES) {
    if (roll < c.weight) {
      city = c.city
      break
    }
    roll -= c.weight
  }
  const g1 = pick(r, GENRES)
  const g2 = pick(r, GENRES)
  const genres = g1 === g2 ? [g1] : [g1, g2]
  const code = ROLE_CODE[role]
  return {
    role,
    n,
    key: `${role}-${n}`,
    email: `lt-${code}-${runId}-${n}@${LOADTEST_EMAIL_DOMAIN}`,
    username: `lt_${code}_${n}_${runId}`,
    fullName,
    city,
    genres: role === "artist" ? genres : [],
    bio: role === "artist" ? `${fullName.split(" ")[0]} performs ${genres.join(" and ").toLowerCase()} around ${city}. (Load-test account.)` : "",
    orgName: role === "organiser" ? `${fullName.split(" ")[1]} ${pick(r, ORG_SUFFIX)} LT${n}` : "",
  }
}
