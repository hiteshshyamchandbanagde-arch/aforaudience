/**
 * BUG-2612-012 - "only the newest request may touch state". Each load
 * calls start() and gets an id; when its response comes back it asks
 * isLatest(id) and drops itself if a newer load (Retry, a city change, a
 * late city auto-apply) has started since. cancel() makes every
 * outstanding id stale (unmount). Pure, no React: the page keeps one in a
 * ref. Self-test: scripts/latest-request.test.ts.
 */
export type LatestRequest = {
  start(): number
  isLatest(id: number): boolean
  cancel(): void
}

export function createLatestRequest(): LatestRequest {
  let current = 0
  return {
    start: () => ++current,
    isLatest: (id) => id === current,
    cancel: () => {
      current++
    },
  }
}

/**
 * Whether a late city auto-apply (the artist's saved location, answered
 * after the page loaded) may still set the filter: only while the city is
 * the starting value and the artist hasn't picked one themselves.
 */
export function mayAutoApplyCity(opts: { userPicked: boolean; current: string; initial: string; candidate: string | null | undefined; options: string[] }): boolean {
  const { userPicked, current, initial, candidate, options } = opts
  if (userPicked || current !== initial) return false
  return !!candidate && options.includes(candidate)
}
