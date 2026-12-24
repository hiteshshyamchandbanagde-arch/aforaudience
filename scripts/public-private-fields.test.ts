// P0 (24 Dec 2026) - public pages sent private fields to visitors.
//
// The public event page put each lineup artist's whole User row (email,
// phone, password hash, tokenVersion, lock / suspend fields) and the
// organiser's whole row (wallet, UPI, Razorpay account, PAN, GSTIN) into
// the page source. This self-test keeps it from coming back:
//   1. the shared selects in src/lib/public-select.ts name no forbidden key;
//   2. in every public page / public route, each Prisma relation to a
//      person (user / organiser / owner / artist / author ...) or to lineup
//      rows uses `select`, never a whole row (`: true`, or `include` /
//      `where` without `select`), and no select there asks for a
//      forbidden field;
//   3. the Prisma client omits User.password by default.
// Reports file + relation / key only, never data.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const FORBIDDEN = [
  'password', 'email', 'phone', 'tokenVersion', 'failedLoginAttempts', 'lockedUntil', 'suspendReason',
  'suspendedByUserId', 'upiId', 'upiQrUrl', 'panNumber', 'gstin',
  'razorpayAccountId', 'razorpayAccountStatus', 'walletBalance', 'feeAmount', 'buyInAmount', 'payerReference',
  'onlineOrderId', 'onlinePaymentId', 'onlineAccountId', 'onlineRefundId', 'onlineRefundProcessedId',
]

// Pages, layouts and routes a visitor without login can reach (and that read
// another person's row). Add new public sources here.
export const PUBLIC_SOURCES = [
  'src/app/(public)/events/[id]/page.tsx',
  'src/app/api/events/[id]/route.ts',
  'src/app/api/events/[id]/seats/route.ts',
  'src/app/api/events/route.ts',
  'src/app/api/events/saved/route.ts',
  'src/app/(public)/artists/[id]/page.tsx',
  'src/app/api/artists/[id]/route.ts',
  'src/app/api/artists/route.ts',
  'src/app/(public)/tours/[slug]/page.tsx',
  'src/app/api/tours/[slug]/route.ts',
  'src/app/api/venues/[id]/route.ts',
  'src/app/venues/page.tsx',
  'src/app/venues/[id]/page.tsx',
]

const PERSON_RELATIONS = ['user', 'organiser', 'owner', 'artist', 'venueOwner', 'author', 'performance', 'lineup', 'performances']

let failures = 0
function check(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (e) {
    failures++
    console.error(`FAIL - ${name}\n  ${(e as Error).message.split('\n').join('\n  ')}`)
  }
}

/** Text of the balanced (...) or {...} block that opens at `open`. */
function block(src: string, open: number): string {
  const o = src[open]
  const c = o === '(' ? ')' : '}'
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === o) depth++
    else if (src[i] === c) {
      depth--
      if (depth === 0) return src.slice(open, i + 1)
    }
  }
  return src.slice(open)
}

/** Keys at depth 1 of an object literal `{ ... }`. */
function topKeys(obj: string): string[] {
  const keys: string[] = []
  let depth = 0
  const re = /[{}()[\]]|(?:\.\.\.)?([A-Za-z_$][\w$]*)\s*:/g
  let m: RegExpExecArray | null
  while ((m = re.exec(obj))) {
    const t = m[0]
    if (t === '{' || t === '(' || t === '[') depth++
    else if (t === '}' || t === ')' || t === ']') depth--
    else if (depth === 1 && m[1] && !t.startsWith('...')) keys.push(m[1])
  }
  return keys
}

/** The part of a file a visitor reaches: a route's GET handler, or the whole page. */
function publicPart(file: string): string {
  const src = read(file)
  if (!file.endsWith('route.ts')) return src
  const start = src.indexOf('export async function GET')
  assert.ok(start >= 0, `${file} has no GET handler`)
  const next = src.indexOf('export async function', start + 10)
  return next < 0 ? src.slice(start) : src.slice(start, next)
}

/** Every `prisma.<model>.<method>( ... )` call text in a file. */
function prismaCalls(src: string): string[] {
  const out: string[] = []
  const re = /\b(?:prisma|tx)\.\w+\.(?:findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|findMany)\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) out.push(block(src, m.index + m[0].length - 1))
  return out
}

/** Problems in one Prisma call: whole-row person relations, forbidden selects. */
export function wholeRowProblems(call: string): string[] {
  const problems: string[] = []
  // `omit` lists fields NOT sent; `where` / `orderBy` filter and sort - none
  // of them returns a row, so only `include` / `select` shapes are checked.
  let noOmit = call.replace(/omit:\s*\{[^{}]*\}/g, 'omit: {}')
  for (const k of ['where', 'orderBy']) {
    const re = new RegExp(`\\b${k}\\s*:\\s*\\{`)
    let m: RegExpExecArray | null
    while ((m = re.exec(noOmit))) {
      const b = block(noOmit, m.index + m[0].length - 1)
      noOmit = noOmit.slice(0, m.index) + `${k}_: {}` + noOmit.slice(m.index + m[0].length - 1 + b.length)
    }
  }
  for (const rel of PERSON_RELATIONS) {
    const re = new RegExp(`\\b${rel}\\s*:\\s*(true\\b|\\{)`, 'g')
    let m: RegExpExecArray | null
    while ((m = re.exec(noOmit))) {
      const before = noOmit.slice(Math.max(0, m.index - 40), m.index)
      if (/_count\s*:\s*\{\s*select\s*:\s*\{\s*$/.test(before)) continue // a count filter, not a row
      if (m[1] === 'true') {
        // `user: true` inside a select of the PARENT is fine only for scalars; relations are rows.
        problems.push(`${rel}: true (whole row)`)
        continue
      }
      const obj = block(noOmit, m.index + m[0].length - 1)
      const keys = topKeys(obj)
      if (!keys.includes('select')) problems.push(`${rel}: { ${keys.join(', ')} } without select (whole row)`)
    }
  }
  for (const key of FORBIDDEN) {
    if (new RegExp(`\\b${key}\\s*:\\s*true\\b`).test(noOmit)) problems.push(`selects forbidden field ${key}`)
  }
  return problems
}

check('wholeRowProblems catches the 24 Dec leak shapes', () => {
  assert.ok(wholeRowProblems(`({ include: { organiser: true } })`).length > 0)
  assert.ok(wholeRowProblems(`({ include: { artist: { include: { user: true } } } })`).length > 0)
  assert.ok(wholeRowProblems(`({ include: { lineup: { where: X, include: { artist: { select: A } } } } })`).length > 0)
  assert.ok(wholeRowProblems(`({ select: { user: { select: { email: true } } } })`).length > 0)
  assert.deepEqual(wholeRowProblems(`({ where: { organiser: { user: { isSuspended: false } }, lineup: { some: X } }, orderBy: { performances: { _count: 'desc' } }, select: { id: true } })`), [])
  assert.deepEqual(wholeRowProblems(`({ omit: { upiId: true }, include: { lineup: { where: X, select: { ...L, artist: { select: A } } }, _count: { select: { performances: { where: W } } } } })`), [])
})

check('the shared public selects exist and name no forbidden key', () => {
  assert.ok(existsSync(join(root, 'src/lib/public-select.ts')), 'src/lib/public-select.ts is missing')
  const src = read('src/lib/public-select.ts')
  const selects = src.split(/export const /).filter((s) => /^PUBLIC_\w+_SELECT\b/.test(s))
  assert.ok(selects.length >= 6, `expected the user, artist, organiser, owner, lineup and venue selects, found ${selects.length}`)
  for (const s of selects) {
    const name = s.match(/^(\w+)/)![1]
    for (const key of FORBIDDEN) assert.ok(!new RegExp(`\\b${key}\\s*:`).test(s), `${name} names forbidden key ${key}`)
  }
})

for (const file of PUBLIC_SOURCES) {
  check(`${file}: no whole-row person or lineup relation, no forbidden select`, () => {
    assert.ok(existsSync(join(root, file)), `${file} is missing - update PUBLIC_SOURCES`)
    const problems = prismaCalls(publicPart(file)).flatMap(wholeRowProblems)
    assert.deepEqual(problems, [], `${file}:\n${problems.join('\n')}`)
  })
}

check('event page and event API do not spread a lineup row with fee / payment fields', () => {
  for (const file of ['src/app/(public)/events/[id]/page.tsx', 'src/app/api/events/[id]/route.ts']) {
    assert.match(read(file), /toPublicLineupRow/, `${file} must strip filter-only lineup fields`)
  }
})

check('events list keeps the published fee and buy-in terms (Find Gigs), drops the rejection reason', () => {
  const route = read('src/app/api/events/route.ts')
  const omitName = route.match(/\bomit:\s*(PUBLIC_\w+)/)?.[1]
  assert.ok(omitName, 'GET /api/events must omit through a named public-select object')
  const lib = read('src/lib/public-select.ts')
  const block = lib.match(new RegExp(`export const ${omitName}\\s*=\\s*\\{([^}]*)\\}`))?.[1]
  assert.ok(block !== undefined, `${omitName} not found in src/lib/public-select.ts`)
  for (const key of ['defaultFeeAmount', 'defaultBuyInAmount']) {
    assert.ok(!new RegExp(`\\b${key}\\s*:`).test(block!), `${omitName} drops ${key}; Find Gigs shows it before applying`)
  }
  assert.match(block!, /\bspecialNotesRejectionReason\s*:\s*true/, `${omitName} must drop specialNotesRejectionReason`)
})

check('Prisma client omits User.password by default; login asks for it by name', () => {
  assert.match(read('src/lib/prisma.ts'), /omit:\s*\{\s*user:\s*\{\s*password:\s*true\s*\}\s*\}/)
  assert.match(read('src/lib/auth.ts'), /select:\s*\{\s*password:\s*true\s*\}/)
})

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nall public-private-fields checks passed')
