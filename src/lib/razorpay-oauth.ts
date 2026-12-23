// R1 / GEN-2612-014 (22 Dec 2026) - Razorpay OAuth (Platform Partner) for
// organisers: "Connect your Razorpay account". Server only, no Prisma import
// here (the DB side is src/lib/razorpay-oauth.server.ts) so every decision
// is unit-testable with an injected env / fetcher / clock
// (scripts/razorpay-oauth.test.ts).
//
// Docs: https://razorpay.com/docs/partners/technology-partners/onboard-businesses/integrate-oauth/integration-steps/
//   authorize: GET  https://auth.razorpay.com/authorize
//   token:     POST https://auth.razorpay.com/token  (authorization_code | refresh_token)
//   revoke:    POST https://auth.razorpay.com/revoke
// Tokens are never logged; callers store them encrypted (token-crypto.ts).
import crypto from 'crypto'

type Env = Record<string, string | undefined>
export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>

export const RAZORPAY_AUTH_BASE = 'https://auth.razorpay.com'
export const STATE_TTL_MS = 10 * 60 * 1000
export const REFRESH_LEEWAY_MS = 5 * 60 * 1000
export const STATE_COOKIE = 'rzp_oauth_state'

// The only two redirect URIs registered on the Razorpay OAuth app.
export const REDIRECT_URI_QA = 'https://qa.aforaudience.com/api/razorpay/oauth/callback'
export const REDIRECT_URI_PROD = 'https://www.aforaudience.com/api/razorpay/oauth/callback'

export type OAuthMode = 'test' | 'live'

/** test unless RAZORPAY_OAUTH_MODE is exactly 'live'. */
export function oauthMode(env: Env = process.env): OAuthMode {
  return env.RAZORPAY_OAUTH_MODE === 'live' ? 'live' : 'test'
}

/**
 * Exactly one of the registered redirect URIs: production deployments use
 * www, everything else (QA, previews, local) uses qa. Previews can't
 * complete the round trip - expected; QA is where the flow is tested.
 */
export function oauthRedirectUri(env: Env = process.env): string {
  return env.VERCEL_ENV === 'production' ? REDIRECT_URI_PROD : REDIRECT_URI_QA
}

export function oauthClientConfigured(env: Env = process.env): boolean {
  return Boolean(env.RAZORPAY_OAUTH_CLIENT_ID && env.RAZORPAY_OAUTH_CLIENT_SECRET)
}

function stateKey(env: Env): Buffer {
  const secret = env.NEXTAUTH_SECRET || env.AUTH_SECRET
  if (!secret) throw new Error('razorpay-oauth: NEXTAUTH_SECRET missing')
  return Buffer.from(crypto.hkdfSync('sha256', secret, 'aforaudience-oauth-state', 'razorpay-oauth-state-v1', 32))
}

function sign(body: string, env: Env): string {
  return crypto.createHmac('sha256', stateKey(env)).update(body).digest('base64url')
}

/**
 * Signed state bound to the user, with a random nonce and issue time. The
 * nonce also goes in an httpOnly cookie (STATE_COOKIE); the callback needs
 * both to match and clears the cookie, which makes the state single-use.
 */
export function createOAuthState(userId: string, opts: { env?: Env; now?: number; nonce?: string } = {}): { state: string; nonce: string } {
  const env = opts.env ?? process.env
  const nonce = opts.nonce ?? crypto.randomBytes(16).toString('base64url')
  const body = Buffer.from(JSON.stringify({ u: userId, n: nonce, t: opts.now ?? Date.now() })).toString('base64url')
  return { state: `${body}.${sign(body, env)}`, nonce }
}

export type StateCheck = { ok: true } | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' | 'wrong_user' | 'replay' }

export function verifyOAuthState(
  state: string | null | undefined,
  expect: { userId: string; cookieNonce: string | null | undefined },
  opts: { env?: Env; now?: number } = {},
): StateCheck {
  const env = opts.env ?? process.env
  const now = opts.now ?? Date.now()
  if (!state || typeof state !== 'string') return { ok: false, reason: 'malformed' }
  const [body, sig, extra] = state.split('.')
  if (!body || !sig || extra !== undefined) return { ok: false, reason: 'malformed' }
  const good = Buffer.from(sign(body, env))
  const given = Buffer.from(sig)
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return { ok: false, reason: 'bad_signature' }
  let payload: { u?: unknown; n?: unknown; t?: unknown }
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (typeof payload.t !== 'number' || typeof payload.n !== 'string' || typeof payload.u !== 'string') return { ok: false, reason: 'malformed' }
  if (now - payload.t > STATE_TTL_MS || payload.t - now > 60_000) return { ok: false, reason: 'expired' }
  if (payload.u !== expect.userId) return { ok: false, reason: 'wrong_user' }
  // Cookie gone (already used / cleared) or a different flow's nonce.
  if (!expect.cookieNonce || expect.cookieNonce !== payload.n) return { ok: false, reason: 'replay' }
  return { ok: true }
}

export function buildAuthorizeUrl(state: string, env: Env = process.env): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: env.RAZORPAY_OAUTH_CLIENT_ID ?? '',
    redirect_uri: oauthRedirectUri(env),
    scope: 'read_write',
    state,
  })
  return `${RAZORPAY_AUTH_BASE}/authorize?${q.toString()}`
}

export type TokenSet = {
  accessToken: string
  refreshToken: string | null
  publicToken: string | null
  expiresAt: Date | null
  razorpayAccountId: string | null
  scope: string | null
}

export function parseTokenResponse(data: any, now: number = Date.now()): TokenSet {
  if (!data || typeof data.access_token !== 'string' || !data.access_token) throw new Error('razorpay-oauth: token response has no access_token')
  const expiresIn = Number(data.expires_in)
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : null,
    publicToken: typeof data.public_token === 'string' ? data.public_token : null,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now + expiresIn * 1000) : null,
    razorpayAccountId: typeof data.razorpay_account_id === 'string' ? data.razorpay_account_id : null,
    scope: Array.isArray(data.scope) ? data.scope.join(' ') : typeof data.scope === 'string' ? data.scope : null,
  }
}

async function postJson(fetcher: Fetcher, path: string, body: Record<string, string>) {
  const res = await fetcher(`${RAZORPAY_AUTH_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  // Error text only: never echo the body (it may hold a token).
  if (!res.ok) throw new Error(`razorpay-oauth: ${path} failed (${res.status}${data?.error ? `, ${String(data.error)}` : ''})`)
  return data
}

export async function exchangeCode(code: string, opts: { env?: Env; fetcher?: Fetcher; now?: number } = {}): Promise<TokenSet> {
  const env = opts.env ?? process.env
  const data = await postJson(opts.fetcher ?? (fetch as unknown as Fetcher), '/token', {
    client_id: env.RAZORPAY_OAUTH_CLIENT_ID ?? '',
    client_secret: env.RAZORPAY_OAUTH_CLIENT_SECRET ?? '',
    grant_type: 'authorization_code',
    redirect_uri: oauthRedirectUri(env),
    code,
    mode: oauthMode(env),
  })
  return parseTokenResponse(data, opts.now)
}

export async function refreshAccessToken(refreshToken: string, opts: { env?: Env; fetcher?: Fetcher; now?: number } = {}): Promise<TokenSet> {
  const env = opts.env ?? process.env
  const data = await postJson(opts.fetcher ?? (fetch as unknown as Fetcher), '/token', {
    client_id: env.RAZORPAY_OAUTH_CLIENT_ID ?? '',
    client_secret: env.RAZORPAY_OAUTH_CLIENT_SECRET ?? '',
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })
  return parseTokenResponse(data, opts.now)
}

export async function revokeAccessToken(accessToken: string, opts: { env?: Env; fetcher?: Fetcher } = {}): Promise<void> {
  const env = opts.env ?? process.env
  await postJson(opts.fetcher ?? (fetch as unknown as Fetcher), '/revoke', {
    client_id: env.RAZORPAY_OAUTH_CLIENT_ID ?? '',
    client_secret: env.RAZORPAY_OAUTH_CLIENT_SECRET ?? '',
    token_type_hint: 'access_token',
    token: accessToken,
  })
}

/** Refresh when the token expires in under 5 minutes (or expiry unknown is treated as valid). */
export function needsRefresh(expiresAt: Date | null, now: number = Date.now()): boolean {
  if (!expiresAt) return false
  return expiresAt.getTime() - now < REFRESH_LEEWAY_MS
}

export type ConnectionStatus = 'CONNECTED' | 'NEEDS_RECONNECT' | 'REVOKED'

/** Minimal store so the refresh flow can be tested without a database. */
export type StoredConnection = {
  id: string
  status: string
  accessTokenEnc: string | null
  refreshTokenEnc: string | null
  tokenExpiresAt: Date | null
}
export type ConnectionStore = {
  find: (organiserId: string, mode: OAuthMode) => Promise<StoredConnection | null>
  update: (id: string, data: Partial<Omit<StoredConnection, 'id'>> & { publicToken?: string | null; scope?: string | null }) => Promise<void>
}
export type Codec = { encrypt: (s: string) => string; decrypt: (s: string) => string }

/**
 * A valid access token for the organiser's connection, refreshing it when
 * under 5 min to expiry. Returns null when not connected / revoked / needs
 * reconnect. A failed refresh marks the connection NEEDS_RECONNECT.
 */
export async function getValidAccessToken(
  organiserId: string,
  deps: { store: ConnectionStore; codec: Codec; env?: Env; fetcher?: Fetcher; now?: number },
): Promise<string | null> {
  const env = deps.env ?? process.env
  const now = deps.now ?? Date.now()
  const conn = await deps.store.find(organiserId, oauthMode(env))
  if (!conn || conn.status !== 'CONNECTED' || !conn.accessTokenEnc) return null
  if (!needsRefresh(conn.tokenExpiresAt, now)) return deps.codec.decrypt(conn.accessTokenEnc)
  try {
    if (!conn.refreshTokenEnc) throw new Error('no refresh token')
    const fresh = await refreshAccessToken(deps.codec.decrypt(conn.refreshTokenEnc), { env, fetcher: deps.fetcher, now })
    await deps.store.update(conn.id, {
      accessTokenEnc: deps.codec.encrypt(fresh.accessToken),
      refreshTokenEnc: fresh.refreshToken ? deps.codec.encrypt(fresh.refreshToken) : conn.refreshTokenEnc,
      tokenExpiresAt: fresh.expiresAt,
      ...(fresh.publicToken ? { publicToken: fresh.publicToken } : {}),
    })
    return fresh.accessToken
  } catch {
    await deps.store.update(conn.id, { status: 'NEEDS_RECONNECT' })
    return null
  }
}

/** Where the callback sends the organiser back to, with the outcome. */
export function payoutsReturnPath(outcome: 'connected' | 'denied' | 'failed'): string {
  return `/dashboard/organiser/payouts?razorpay=${outcome}`
}

// R3 / GEN-2612-024 - venue owners connect too. Which role a connect /
// status / disconnect is for: `?as=venue` (start, status, disconnect) and,
// between start and callback, an httpOnly cookie (ROLE_COOKIE) next to the
// state cookie. Anything else = organiser (R1 behaviour unchanged).
export const ROLE_COOKIE = 'rzp_oauth_role'
// R4 / GEN-2612-025 - 'artist' connects the caller's Artist profile.
export type ConnectRole = 'organiser' | 'venue' | 'artist'

export function parseConnectRole(v: string | null | undefined): ConnectRole {
  return v === 'venue' ? 'venue' : v === 'artist' ? 'artist' : 'organiser'
}

/** Where the callback sends the user back to, per role. */
export function connectReturnPath(role: ConnectRole, outcome: 'connected' | 'denied' | 'failed'): string {
  if (role === 'artist') return `/dashboard/artist/edit?razorpay=${outcome}`
  return role === 'venue' ? `/dashboard/venue/edit?razorpay=${outcome}` : payoutsReturnPath(outcome)
}
