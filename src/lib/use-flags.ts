"use client"

import { useEffect, useState } from "react"

// G6 (22 Dec 2026) - client read of /api/flags. Every flag is OFF until the
// server says ON (and stays OFF if the fetch fails), so a flagged link never
// flashes in. One fetch per page load, shared by every caller.
export type ClientFlags = { faq: boolean; installPrompt: boolean; audienceUpi: boolean }
const OFF: ClientFlags = { faq: false, installPrompt: false, audienceUpi: false }
let pending: Promise<ClientFlags> | null = null

function load(): Promise<ClientFlags> {
  if (!pending) {
    pending = fetch("/api/flags", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : OFF))
      .then((d) => ({ faq: d?.faq === true, installPrompt: d?.installPrompt === true, audienceUpi: d?.audienceUpi === true }))
      .catch(() => OFF)
  }
  return pending
}

export function useFlag(name: keyof ClientFlags): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let cancelled = false
    load().then((f) => {
      if (!cancelled) setOn(f[name])
    })
    return () => {
      cancelled = true
    }
  }, [name])
  return on
}
