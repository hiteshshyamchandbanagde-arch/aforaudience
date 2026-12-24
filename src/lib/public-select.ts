// P0 (24 Dec 2026) - private fields on public pages.
//
// The ONE place that says which columns of another person's row may leave
// the server on a public page, a public API route, or as props to a client
// component. Every public query selects through these objects; no whole
// User / Artist / Organiser / VenueOwner / Performance row is ever included
// and spread into a response. `scripts/public-select.test.ts` fails if a
// forbidden key appears here or a public source goes back to a whole-row
// include.

/** Keys that must never reach a visitor (or another logged-in user). */
export const FORBIDDEN_PUBLIC_KEYS = [
  'password',
  'email',
  'phone',
  'tokenVersion',
  'failedLoginAttempts',
  'lockedUntil',
  'isSuspended',
  'suspendedAt',
  'suspendReason',
  'suspendedByUserId',
  'defaultCityLat',
  'defaultCityLng',
  'upiId',
  'upiQrUrl',
  'panNumber',
  'gstin',
  'razorpayAccountId',
  'razorpayAccountStatus',
  'walletBalance',
  'feeAmount',
  'buyInAmount',
  'payerReference',
  'onlineOrderId',
  'onlinePaymentId',
  'onlineAccountId',
  'onlineRefundId',
  'onlineRefundProcessedId',
  'onlineRefundLastError',
] as const

/** A person as anyone may see them: name, picture, bio. */
export const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  displayName: true,
  avatar: true,
} as const

/**
 * Batch 3 item 6 - Artist columns the public artist page leaves out: the
 * payment details (P0, 24 Dec), the internal artist code and the admin's
 * headliner note.
 */
export const PUBLIC_ARTIST_PAGE_OMIT = {
  upiId: true,
  upiQrUrl: true,
  code: true,
  headlinerNote: true,
} as const

/** Event columns an artist page tour-stop card needs, nothing else. */
export const PUBLIC_TOUR_STOP_SELECT = {
  id: true,
  title: true,
  date: true,
  startTime: true,
  venue: { select: { name: true, city: true } },
  tour: { select: { title: true, slug: true } },
} as const

export const PUBLIC_ARTIST_SELECT = {
  id: true,
  userId: true,
  bio: true,
  genre: true,
  styleTag: true,
  tagline: true,
  isSceneStatusHeadliner: true,
  user: { select: PUBLIC_USER_SELECT },
} as const

export const PUBLIC_ORGANISER_SELECT = {
  id: true,
  userId: true,
  orgName: true,
  bio: true,
  isApproved: true,
  user: { select: PUBLIC_USER_SELECT },
} as const

/** Venue owner: who owns it, never how to pay them. */
export const PUBLIC_VENUE_OWNER_SELECT = {
  id: true,
  userId: true,
  bio: true,
  isApproved: true,
  user: { select: PUBLIC_USER_SELECT },
} as const

/**
 * A lineup row as the public sees it. `compensationType`, `directPayStatus`
 * and `cancelledAt` are only here so `publicLineup()` can drop unpaid
 * buy-ins; strip them with `toPublicLineupRow` before sending. Fee and
 * buy-in amounts and every payment / refund reference stay on the server.
 */
export const PUBLIC_LINEUP_SELECT = {
  id: true,
  eventId: true,
  artistId: true,
  slot: true,
  duration: true,
  isFeaturedVouch: true,
  cancelledAt: true,
  compensationType: true,
  directPayStatus: true,
} as const

/** Drop the filter-only fields of a lineup row before it leaves the server. */
export function toPublicLineupRow<T extends Record<string, unknown>>(row: T): Omit<T, 'cancelledAt' | 'compensationType' | 'directPayStatus' | 'buyInAmount' | 'feeAmount'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { cancelledAt, compensationType, directPayStatus, buyInAmount, feeAmount, ...rest } = row
  return rest
}

export const PUBLIC_VENUE_SELECT = {
  id: true,
  ownerId: true,
  name: true,
  address: true,
  city: true,
  state: true,
  country: true,
  lat: true,
  lng: true,
  placeId: true,
  mapsUrl: true,
  capacity: true,
  photos: true,
  facilities: true,
  acousticRating: true,
  isApproved: true,
  createdAt: true,
  // Batch 3 item 6 - no rental rates (rateType, hourlyRate, dailyRate,
  // minDurationHours) in public event data: they are for organisers only
  // (GEN-2612-010), and no public event page uses them. Organisers get
  // them from /api/events/[id]/owner and the venue API's own rate gate.
  seatingMode: true,
} as const

/** Rate columns that never go out in public event data (see above). */
export const VENUE_RATE_KEYS = ['rateType', 'hourlyRate', 'dailyRate', 'minDurationHours'] as const

/**
 * Event columns a visitor must not get. Everything else on Event is what
 * the public event page renders (title, date, prices, terms, notes...).
 * The events list uses PUBLIC_EVENT_LIST_OMIT instead (keeps fee / buy-in).
 */
export const PUBLIC_EVENT_OMIT = {
  specialNotesRejectionReason: true,
  defaultFeeAmount: true,
  defaultBuyInAmount: true,
} as const

/**
 * Event columns the events LIST (`GET /api/events`) leaves out. The default
 * fee and buy-in are the event's published terms: the artist's Find Gigs
 * card shows them before applying (24 Dec part 2), so the list keeps them.
 * The organiser-only rejection reason stays out.
 */
export const PUBLIC_EVENT_LIST_OMIT = {
  specialNotesRejectionReason: true,
} as const

/**
 * Walk a JSON value and return the paths of any forbidden data key. Used by
 * the self-test and the e2e spec; it reports KEYS and paths, never values.
 */
export function findForbiddenKeys(value: unknown, path = '$', out: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((v, i) => findForbiddenKeys(v, `${path}[${i}]`, out))
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if ((FORBIDDEN_PUBLIC_KEYS as readonly string[]).includes(k) && v !== undefined) out.push(`${path}.${k}`)
      findForbiddenKeys(v, `${path}.${k}`, out)
    }
  }
  return out
}
