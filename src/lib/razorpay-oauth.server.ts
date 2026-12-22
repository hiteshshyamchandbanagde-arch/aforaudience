// R1 / GEN-2612-014 (22 Dec 2026) - DB side of Razorpay OAuth: the Prisma
// store for OrganiserRazorpayConnection and getOrganiserRazorpayToken().
// Pure logic + self-tests live in src/lib/razorpay-oauth.ts.
import prisma from '@/lib/prisma'
import { decryptToken, encryptToken } from '@/lib/token-crypto'
import { getValidAccessToken, oauthMode, type ConnectionStore, type TokenSet } from '@/lib/razorpay-oauth'

export const prismaConnectionStore: ConnectionStore = {
  find: (organiserId, mode) =>
    prisma.organiserRazorpayConnection.findUnique({ where: { organiserId_mode: { organiserId, mode } } }),
  update: async (id, data) => {
    await prisma.organiserRazorpayConnection.update({ where: { id }, data })
  },
}

export const tokenCodec = { encrypt: (s: string) => encryptToken(s), decrypt: (s: string) => decryptToken(s) }

/** A valid access token for the organiser (refreshed if < 5 min left), or null. */
export function getOrganiserRazorpayToken(organiserId: string): Promise<string | null> {
  return getValidAccessToken(organiserId, { store: prismaConnectionStore, codec: tokenCodec })
}

/** Saves (or replaces) the organiser's connection for the current mode. */
export async function saveOrganiserConnection(organiserId: string, tokens: TokenSet): Promise<void> {
  const mode = oauthMode()
  const data = {
    razorpayAccountId: tokens.razorpayAccountId ?? '',
    accessTokenEnc: encryptToken(tokens.accessToken),
    refreshTokenEnc: tokens.refreshToken ? encryptToken(tokens.refreshToken) : null,
    publicToken: tokens.publicToken,
    tokenExpiresAt: tokens.expiresAt,
    scope: tokens.scope,
    status: 'CONNECTED',
    connectedAt: new Date(),
    revokedAt: null,
  }
  await prisma.organiserRazorpayConnection.upsert({
    where: { organiserId_mode: { organiserId, mode } },
    create: { organiserId, mode, ...data },
    update: data,
  })
}

export type ConnectionView = { status: 'NOT_CONNECTED' | 'CONNECTED' | 'NEEDS_RECONNECT'; accountId: string | null; mode: 'test' | 'live' }

/** What the Payouts page shows. A revoked row reads as not connected. */
export async function getConnectionView(organiserId: string): Promise<ConnectionView> {
  const mode = oauthMode()
  const row = await prisma.organiserRazorpayConnection.findUnique({ where: { organiserId_mode: { organiserId, mode } } })
  if (!row || row.status === 'REVOKED') return { status: 'NOT_CONNECTED', accountId: null, mode }
  return { status: row.status === 'NEEDS_RECONNECT' ? 'NEEDS_RECONNECT' : 'CONNECTED', accountId: row.razorpayAccountId || null, mode }
}
