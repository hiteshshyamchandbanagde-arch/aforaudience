// Pure (no Prisma / web-push) so scripts/push-log.test.ts runs without a DB.

/**
 * GEN-2612-012 - one structured line per send, so server-side delivery
 * can be proven from Vercel logs: label (the push title), recipient user
 * id, subscriptions tried, sent count, failure status codes, dead
 * subscriptions removed. No PII beyond user ids (no endpoints, no body).
 */
export interface PushDeliveryLog {
  tag: "push-delivery"
  label: string
  userId: string
  subscriptions: number
  sent: number
  failed: number
  failureCodes: (number | string)[]
  removed: number
}

export function pushDeliveryLog(input: {
  label: string
  userId: string
  subscriptions: number
  results: { ok: boolean; statusCode?: number | string | null; removed?: boolean }[]
}): PushDeliveryLog {
  const failures = input.results.filter((r) => !r.ok)
  return {
    tag: "push-delivery",
    label: input.label,
    userId: input.userId,
    subscriptions: input.subscriptions,
    sent: input.results.length - failures.length,
    failed: failures.length,
    failureCodes: failures.map((r) => r.statusCode ?? "error"),
    removed: input.results.filter((r) => r.removed).length,
  }
}
