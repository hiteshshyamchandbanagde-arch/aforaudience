"use client"

// New-logo switch, client side (see src/lib/new-logo-preview.ts).
// ON by default since 13 Dec 2026. Applies ?newlogo=0 (fallback to the old
// logo, sets cookie afa_newlogo=0) / ?newlogo=1 (clears it) and exposes
// useNewLogo().
//
// The server render (and hydration) uses the default, ON; only a browser
// with the fallback cookie/param re-renders to OFF after hydration.
// The runtime favicon swap (#814) is gone: the default icon files are the
// new-logo art now, so there is nothing to swap.

import { createContext, useContext, useEffect, useSyncExternalStore } from "react"
import { isNewLogoOn, newLogoCookieString, parseNewLogoParam } from "@/lib/new-logo-preview"

const NewLogoContext = createContext(true)

/** True when the new logo is ON for this browser. ON by default. */
export function useNewLogo(): boolean {
  return useContext(NewLogoContext)
}

const noopSubscribe = () => () => {}
const readOn = () => isNewLogoOn(document.cookie, window.location.search)
const serverOn = () => true

export default function NewLogoProvider({ children }: { children: React.ReactNode }) {
  const on = useSyncExternalStore(noopSubscribe, readOn, serverOn)

  useEffect(() => {
    const p = parseNewLogoParam(window.location.search)
    if (p) document.cookie = newLogoCookieString(p)
  }, [])

  return <NewLogoContext.Provider value={on}>{children}</NewLogoContext.Provider>
}
