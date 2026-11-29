// Load test step 2a (29 Nov 2026) - HTTP client for the organic account
// runner. One Client (= one cookie jar) per account, so each account is its
// own browser as far as the server can tell. Retries only network errors
// and 5xx (max 2, reported back as `retried`); never retries 4xx.

/** Parsed JSON body; fields are read defensively by callers. */
export type Json = Record<string, unknown> | null

export interface HttpResult {
  status: number | null // null = network error after retries
  ms: number
  retried: number
  json: Json
  text: string
  error: string | null
}

/**
 * next.config has trailingSlash: true, so /api/x answers 308 -> /api/x/.
 * The client never follows redirects (it would turn a POST into a GET), so
 * every path gets its trailing slash here, before any query string.
 */
export function withTrailingSlash(path: string): string {
  const q = path.search(/[?#]/)
  const p = q < 0 ? path : path.slice(0, q)
  const rest = q < 0 ? "" : path.slice(q)
  return (p.endsWith("/") ? p : p + "/") + rest
}

const RETRYABLE = (s: number | null) => s === null || s >= 500
export const MAX_RETRIES = 2

export class Client {
  private jar = new Map<string, string>()
  constructor(
    readonly baseUrl: string,
    private readonly bypassSecret?: string,
    private readonly timeoutMs = 30_000,
  ) {}

  private storeCookies(res: Response) {
    const set = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? []
    for (const c of set) {
      const [pair, ...attrs] = c.split(";")
      const eq = pair.indexOf("=")
      if (eq < 0) continue
      const name = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === ""
      if (expired) this.jar.delete(name)
      else this.jar.set(name, value)
    }
  }
  hasCookie(pred: (name: string) => boolean): boolean {
    return [...this.jar.keys()].some(pred)
  }

  async request(method: string, path: string, opts: { json?: unknown; form?: Record<string, string>; body?: FormData } = {}): Promise<HttpResult> {
    const headers: Record<string, string> = { accept: "application/json", "user-agent": "afa-loadtest/2a" }
    if (this.bypassSecret) headers["x-vercel-protection-bypass"] = this.bypassSecret
    let body: BodyInit | undefined
    if (opts.json !== undefined) {
      headers["content-type"] = "application/json"
      body = JSON.stringify(opts.json)
    } else if (opts.form) {
      headers["content-type"] = "application/x-www-form-urlencoded"
      body = new URLSearchParams(opts.form).toString()
    } else if (opts.body) body = opts.body

    let retried = 0
    let last: HttpResult = { status: null, ms: 0, retried: 0, json: null, text: "", error: null }
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        retried++
        await new Promise((r) => setTimeout(r, 500 * attempt))
      }
      const t0 = Date.now()
      try {
        if (this.jar.size) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ")
        const res = await fetch(this.baseUrl + withTrailingSlash(path), {
          method,
          headers,
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeoutMs),
        })
        this.storeCookies(res)
        const text = await res.text()
        let json: Json = null
        try {
          const parsed: unknown = text ? JSON.parse(text) : null
          json = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
        } catch {
          /* HTML / empty */
        }
        last = {
          status: res.status,
          ms: Date.now() - t0,
          retried,
          json,
          text: text.slice(0, 500),
          error: res.status >= 400 ? String(json?.error ?? json?.message ?? text.slice(0, 200)) : null,
        }
      } catch (e) {
        last = { status: null, ms: Date.now() - t0, retried, json: null, text: "", error: `network: ${e instanceof Error ? e.message : String(e)}` }
      }
      if (!RETRYABLE(last.status)) break
    }
    // ms = the last attempt; earlier failed attempts show up as `retried`.
    return last
  }

  /** next-auth credentials sign-in exactly as the login form does it. */
  async signIn(identifier: string, password: string): Promise<HttpResult> {
    const csrf = await this.request("GET", "/api/auth/csrf")
    const csrfToken = typeof csrf.json?.csrfToken === "string" ? csrf.json.csrfToken : ""
    if (!csrfToken) return { ...csrf, error: csrf.error ?? "no csrfToken" }
    const cb = await this.request("POST", "/api/auth/callback/credentials", {
      form: { csrfToken, identifier, password, json: "true", callbackUrl: this.baseUrl + "/" },
    })
    const loggedIn = this.hasCookie((n) => n.endsWith("next-auth.session-token") || n.includes("next-auth.session-token."))
    if (!loggedIn) {
      const url = typeof cb.json?.url === "string" ? cb.json.url : ""
      const m = /[?&]error=([^&]+)/.exec(url)
      return { ...cb, status: cb.status ?? 0, error: `sign-in failed${m ? `: ${decodeURIComponent(m[1])}` : ""}` }
    }
    return { ...cb, error: null, ms: csrf.ms + cb.ms }
  }
}
