// R1 / GEN-2612-014 (22 Dec 2026) - self-tests for src/lib/razorpay-oauth.ts:
// redirect-URI builder, mode, authorize URL, state sign / verify / expiry /
// replay, token response parsing, refresh decision, and the refresh flow
// (getValidAccessToken) with an injected fetcher + in-memory store.
// Regression shape: on origin/qa the module does not exist, so this fails;
// on the branch it passes.
//
//   npx tsx scripts/razorpay-oauth.test.ts
import assert from 'node:assert/strict'
import {
  REDIRECT_URI_PROD,
  REDIRECT_URI_QA,
  STATE_TTL_MS,
  buildAuthorizeUrl,
  createOAuthState,
  exchangeCode,
  getValidAccessToken,
  needsRefresh,
  oauthClientConfigured,
  oauthMode,
  oauthRedirectUri,
  parseTokenResponse,
  payoutsReturnPath,
  revokeAccessToken,
  verifyOAuthState,
  type ConnectionStore,
  type Fetcher,
  type StoredConnection,
} from '../src/lib/razorpay-oauth'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const env = { NEXTAUTH_SECRET: 'test-secret', RAZORPAY_OAUTH_CLIENT_ID: 'cid', RAZORPAY_OAUTH_CLIENT_SECRET: 'csecret' }
const T0 = 1_766_400_000_000
const MIN = 60_000

function fakeFetcher(responses: Array<{ ok: boolean; status: number; body: any }>) {
  const calls: Array<{ url: string; body: any }> = []
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    const r = responses.shift()
    if (!r) throw new Error('no more responses')
    return { ok: r.ok, status: r.status, json: async () => r.body }
  }
  return { fetcher, calls }
}

const codec = { encrypt: (s: string) => `enc(${s})`, decrypt: (s: string) => s.replace(/^enc\((.*)\)$/, '$1') }

function memStore(conn: StoredConnection | null) {
  const updates: any[] = []
  const store: ConnectionStore = {
    find: async () => conn,
    update: async (_id, data) => {
      updates.push(data)
      if (conn) Object.assign(conn, data)
    },
  }
  return { store, updates }
}

async function main() {
  await test('redirect URI is exactly one of the two registered URIs', () => {
    assert.equal(oauthRedirectUri({}), REDIRECT_URI_QA)
    assert.equal(oauthRedirectUri({ VERCEL_ENV: 'preview' }), REDIRECT_URI_QA)
    assert.equal(oauthRedirectUri({ VERCEL_ENV: 'production' }), REDIRECT_URI_PROD)
    assert.equal(REDIRECT_URI_QA, 'https://qa.aforaudience.com/api/razorpay/oauth/callback')
    assert.equal(REDIRECT_URI_PROD, 'https://www.aforaudience.com/api/razorpay/oauth/callback')
  })

  await test('mode is test unless RAZORPAY_OAUTH_MODE is exactly live', () => {
    assert.equal(oauthMode({}), 'test')
    assert.equal(oauthMode({ RAZORPAY_OAUTH_MODE: 'LIVE' }), 'test')
    assert.equal(oauthMode({ RAZORPAY_OAUTH_MODE: 'live' }), 'live')
  })

  await test('client configured needs both id and secret', () => {
    assert.equal(oauthClientConfigured({ RAZORPAY_OAUTH_CLIENT_ID: 'a' }), false)
    assert.equal(oauthClientConfigured(env), true)
  })

  await test('authorize URL has code, client id, redirect, read_write scope and state', () => {
    const u = new URL(buildAuthorizeUrl('st.sig', env))
    assert.equal(u.origin + u.pathname, 'https://auth.razorpay.com/authorize')
    assert.equal(u.searchParams.get('response_type'), 'code')
    assert.equal(u.searchParams.get('client_id'), 'cid')
    assert.equal(u.searchParams.get('redirect_uri'), REDIRECT_URI_QA)
    assert.equal(u.searchParams.get('scope'), 'read_write')
    assert.equal(u.searchParams.get('state'), 'st.sig')
  })

  await test('state: valid for the same user + cookie nonce within 10 min', () => {
    const { state, nonce } = createOAuthState('user1', { env, now: T0 })
    assert.deepEqual(verifyAt(state, 'user1', nonce, T0 + 9 * MIN), { ok: true })
  })

  await test('state: expired after 10 min', () => {
    const { state, nonce } = createOAuthState('user1', { env, now: T0 })
    assert.deepEqual(verifyAt(state, 'user1', nonce, T0 + STATE_TTL_MS + 1), { ok: false, reason: 'expired' })
  })

  await test('state: bound to the user', () => {
    const { state, nonce } = createOAuthState('user1', { env, now: T0 })
    assert.deepEqual(verifyAt(state, 'user2', nonce, T0), { ok: false, reason: 'wrong_user' })
  })

  await test('state: replay (cookie cleared after first use, or other nonce) is rejected', () => {
    const { state } = createOAuthState('user1', { env, now: T0 })
    assert.deepEqual(verifyAt(state, 'user1', null, T0), { ok: false, reason: 'replay' })
    assert.deepEqual(verifyAt(state, 'user1', 'other-nonce', T0), { ok: false, reason: 'replay' })
  })

  await test('state: tampered body / signature / other secret rejected; junk is malformed', () => {
    const { state, nonce } = createOAuthState('user1', { env, now: T0 })
    const [body, sig] = state.split('.')
    const forged = Buffer.from(JSON.stringify({ u: 'user1', n: nonce, t: T0 + 1 })).toString('base64url')
    assert.equal(verifyAt(`${forged}.${sig}`, 'user1', nonce, T0).ok, false)
    assert.equal(verifyAt(`${body}.${sig.slice(0, -2)}xx`, 'user1', nonce, T0).ok, false)
    const other = createOAuthState('user1', { env: { NEXTAUTH_SECRET: 'other' }, now: T0, nonce })
    assert.deepEqual(verifyAt(other.state, 'user1', nonce, T0), { ok: false, reason: 'bad_signature' })
    assert.deepEqual(verifyAt('', 'user1', nonce, T0), { ok: false, reason: 'malformed' })
    assert.deepEqual(verifyAt('a.b.c', 'user1', nonce, T0), { ok: false, reason: 'malformed' })
  })

  await test('token response parsing: account id, expiry, public token, scope', () => {
    const t = parseTokenResponse({ access_token: 'A', refresh_token: 'R', public_token: 'rzp_test_oauth_P', expires_in: 7776000, razorpay_account_id: 'acc_X', scope: ['read_write'] }, T0)
    assert.equal(t.accessToken, 'A')
    assert.equal(t.refreshToken, 'R')
    assert.equal(t.publicToken, 'rzp_test_oauth_P')
    assert.equal(t.razorpayAccountId, 'acc_X')
    assert.equal(t.scope, 'read_write')
    assert.equal(t.expiresAt?.getTime(), T0 + 7776000 * 1000)
    assert.throws(() => parseTokenResponse({}))
  })

  await test('exchangeCode posts authorization_code with redirect + mode', async () => {
    const { fetcher, calls } = fakeFetcher([{ ok: true, status: 200, body: { access_token: 'A', refresh_token: 'R', expires_in: 3600, razorpay_account_id: 'acc_1' } }])
    const t = await exchangeCode('CODE', { env, fetcher, now: T0 })
    assert.equal(t.razorpayAccountId, 'acc_1')
    assert.equal(calls[0].url, 'https://auth.razorpay.com/token')
    assert.deepEqual(calls[0].body, { client_id: 'cid', client_secret: 'csecret', grant_type: 'authorization_code', redirect_uri: REDIRECT_URI_QA, code: 'CODE', mode: 'test' })
  })

  await test('exchangeCode error does not echo the response body', async () => {
    const { fetcher } = fakeFetcher([{ ok: false, status: 400, body: { error: 'invalid_grant', access_token: 'LEAK' } }])
    await assert.rejects(exchangeCode('bad', { env, fetcher }), (e: Error) => !e.message.includes('LEAK') && e.message.includes('invalid_grant'))
  })

  await test('revoke posts token_type_hint access_token', async () => {
    const { fetcher, calls } = fakeFetcher([{ ok: true, status: 200, body: { message: 'Token Revoked' } }])
    await revokeAccessToken('A', { env, fetcher })
    assert.equal(calls[0].url, 'https://auth.razorpay.com/revoke')
    assert.deepEqual(calls[0].body, { client_id: 'cid', client_secret: 'csecret', token_type_hint: 'access_token', token: 'A' })
  })

  await test('refresh decision: < 5 min to expiry refreshes; unknown expiry does not', () => {
    assert.equal(needsRefresh(new Date(T0 + 6 * MIN), T0), false)
    assert.equal(needsRefresh(new Date(T0 + 5 * MIN - 1), T0), true)
    assert.equal(needsRefresh(new Date(T0 - MIN), T0), true)
    assert.equal(needsRefresh(null, T0), false)
  })

  await test('getValidAccessToken: fresh token returned without a network call', async () => {
    const { store, updates } = memStore({ id: 'c1', status: 'CONNECTED', accessTokenEnc: 'enc(A)', refreshTokenEnc: 'enc(R)', tokenExpiresAt: new Date(T0 + 60 * MIN) })
    const { fetcher, calls } = fakeFetcher([])
    assert.equal(await getValidAccessToken('o1', { store, codec, env, fetcher, now: T0 }), 'A')
    assert.equal(calls.length, 0)
    assert.equal(updates.length, 0)
  })

  await test('getValidAccessToken: near expiry refreshes and stores encrypted tokens', async () => {
    const conn = { id: 'c1', status: 'CONNECTED', accessTokenEnc: 'enc(A)', refreshTokenEnc: 'enc(R)', tokenExpiresAt: new Date(T0 + 2 * MIN) }
    const { store, updates } = memStore(conn)
    const { fetcher, calls } = fakeFetcher([{ ok: true, status: 200, body: { access_token: 'A2', refresh_token: 'R2', expires_in: 3600 } }])
    assert.equal(await getValidAccessToken('o1', { store, codec, env, fetcher, now: T0 }), 'A2')
    assert.deepEqual(calls[0].body, { client_id: 'cid', client_secret: 'csecret', grant_type: 'refresh_token', refresh_token: 'R' })
    assert.equal(updates[0].accessTokenEnc, 'enc(A2)')
    assert.equal(updates[0].refreshTokenEnc, 'enc(R2)')
    assert.equal(conn.tokenExpiresAt.getTime(), T0 + 3600 * 1000)
  })

  await test('getValidAccessToken: refresh failure marks NEEDS_RECONNECT and returns null', async () => {
    const conn = { id: 'c1', status: 'CONNECTED', accessTokenEnc: 'enc(A)', refreshTokenEnc: 'enc(R)', tokenExpiresAt: new Date(T0 - MIN) }
    const { store } = memStore(conn)
    const { fetcher } = fakeFetcher([{ ok: false, status: 400, body: { error: 'invalid_grant' } }])
    assert.equal(await getValidAccessToken('o1', { store, codec, env, fetcher, now: T0 }), null)
    assert.equal(conn.status, 'NEEDS_RECONNECT')
  })

  await test('getValidAccessToken: missing / revoked / needs-reconnect connection -> null', async () => {
    assert.equal(await getValidAccessToken('o1', { store: memStore(null).store, codec, env, now: T0 }), null)
    const revoked = memStore({ id: 'c1', status: 'REVOKED', accessTokenEnc: null, refreshTokenEnc: null, tokenExpiresAt: null })
    assert.equal(await getValidAccessToken('o1', { store: revoked.store, codec, env, now: T0 }), null)
    const nr = memStore({ id: 'c1', status: 'NEEDS_RECONNECT', accessTokenEnc: 'enc(A)', refreshTokenEnc: 'enc(R)', tokenExpiresAt: null })
    assert.equal(await getValidAccessToken('o1', { store: nr.store, codec, env, now: T0 }), null)
  })

  await test('payouts return path carries the outcome', () => {
    assert.equal(payoutsReturnPath('connected'), '/dashboard/organiser/payouts?razorpay=connected')
    assert.equal(payoutsReturnPath('denied'), '/dashboard/organiser/payouts?razorpay=denied')
  })

  console.log(`\n${passed} passed`)
}

function verifyAt(state: string, userId: string, cookieNonce: string | null, now: number) {
  return verifyOAuthState(state, { userId, cookieNonce }, { env, now })
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
