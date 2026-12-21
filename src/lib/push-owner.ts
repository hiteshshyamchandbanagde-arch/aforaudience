// BUG-2612-048 - one phone, two accounts: a browser has exactly one push
// endpoint, and PushSubscription.endpoint is unique, so the row for this
// device can only ever belong to one user. Whoever is signed in and asks
// to (re-)register it owns it now; signing out releases it.
//
// Pure, so scripts/push-owner.test.ts can check every case without a DB.

export type EndpointOwnerAction =
  | { action: 'create'; userId: string }
  | { action: 'reassign'; fromUserId: string; userId: string }
  | { action: 'refresh'; userId: string }

/** Who owns this endpoint after `currentUserId` registers it. */
export function decideEndpointOwner(existingOwnerId: string | null | undefined, currentUserId: string): EndpointOwnerAction {
  if (!existingOwnerId) return { action: 'create', userId: currentUserId }
  if (existingOwnerId !== currentUserId) return { action: 'reassign', fromUserId: existingOwnerId, userId: currentUserId }
  return { action: 'refresh', userId: currentUserId }
}

/**
 * Whether a sign-out may delete this endpoint's row: only the signed-in
 * owner can release it (an endpoint string must not let one user remove
 * another user's subscription).
 */
export function mayReleaseEndpoint(existingOwnerId: string | null | undefined, currentUserId: string): boolean {
  return Boolean(existingOwnerId) && existingOwnerId === currentUserId
}
