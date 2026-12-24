// Pure send/retry logic for web push (no Prisma), so
// scripts/push-send.test.ts runs without a DB. Batch 3 item 8 (24 Dec):
// 4 of 6 admin pushes lost the web.push.apple.com row with no HTTP status
// and an empty message - the connection itself failed. Node gives each
// address only 250 ms to connect by default (autoSelectFamilyAttemptTimeout),
// likely too short for Apple from bom1. So: one shared keep-alive agent with
// a 2.5 s per-address attempt, a 10 s request timeout, and one retry on a
// connection error (never on an HTTP answer).
import https from "node:https"

export const PUSH_AGENT_OPTIONS = {
  keepAlive: true,
  autoSelectFamilyAttemptTimeout: 2500,
} as const
export const PUSH_TIMEOUT_MS = 10_000

/** One agent for every push, so sockets to Apple/Google are reused. */
export const pushAgent = new https.Agent(PUSH_AGENT_OPTIONS)

/** Host of a push endpoint only - never the full endpoint (it is a credential). */
export function pushHost(endpoint: string): string {
  try {
    return new URL(endpoint).host
  } catch {
    return "invalid-endpoint"
  }
}

/**
 * A short code for a failed send: the HTTP status when the push service
 * answered, else the error's own code (ECONNRESET, ETIMEDOUT...), else the
 * first code inside an AggregateError, else its name, else "error".
 */
export function errorCode(err: any): number | string {
  if (typeof err?.statusCode === "number") return err.statusCode
  if (err?.code) return String(err.code)
  const inner = Array.isArray(err?.errors) ? err.errors.map((e: any) => e?.code).filter(Boolean) : []
  if (inner.length) return String(inner[0])
  if (err?.name && err.name !== "Error") return String(err.name)
  return "error"
}

/** A connection-level failure: the push service never answered. */
export function isConnectionError(err: any): boolean {
  return typeof err?.statusCode !== "number"
}

export interface PushSub {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export type SendFn = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  body: string,
  options: Record<string, unknown>
) => Promise<unknown>

export type SendResult =
  | { ok: true }
  | { ok: false; statusCode: number | string; err: any }

/**
 * Sends to one device, retrying once if the connection failed. Never
 * throws: the result says what happened, so one bad device cannot stop
 * the others (callers run these in parallel).
 */
export async function sendWithRetry(
  send: SendFn,
  sub: PushSub,
  body: string,
  options: Record<string, unknown>,
  log: (line: string, details: Record<string, unknown>) => void = (line, details) => console.error(line, JSON.stringify(details))
): Promise<SendResult> {
  const target = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }
  const opts = { ...options, agent: pushAgent, timeout: PUSH_TIMEOUT_MS }
  let lastErr: any
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await send(target, body, opts)
      return { ok: true }
    } catch (err: any) {
      lastErr = err
      if (!isConnectionError(err)) break // an HTTP answer: never retry
      if (attempt === 1) continue
    }
  }
  const code = errorCode(lastErr)
  if (!(lastErr?.statusCode === 404 || lastErr?.statusCode === 410)) {
    log("[push] send failed", {
      sub: sub.id,
      host: pushHost(sub.endpoint),
      statusCode: lastErr?.statusCode ?? null,
      name: lastErr?.name ?? null,
      code: lastErr?.code ?? null,
      errors: Array.isArray(lastErr?.errors) ? lastErr.errors.map((e: any) => e?.code ?? null) : [],
      retried: isConnectionError(lastErr),
    })
  }
  return { ok: false, statusCode: code, err: lastErr }
}
