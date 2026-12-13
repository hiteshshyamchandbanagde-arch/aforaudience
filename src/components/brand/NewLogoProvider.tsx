"use client"

// New-logo preview switch, client side (see src/lib/new-logo-preview.ts).
// Applies ?newlogo=1 / ?newlogo=0 to the cookie and exposes useNewLogo().
// When ON it also swaps the favicon and apple-touch icon at runtime to
// the new-logo files (/brand/newmark/). When OFF it renders nothing extra and touches nothing.
//
// Round 2: the real favicon fix is server-side (src/proxy.ts rewrites the
// icon URLs to the v2 files when the cookie is set). This runtime swap is
// kept only for the very first ?newlogo=1 page: the browser asks for the
// icon before this provider has set the cookie, so the proxy can't help
// on that one load. The /brand/v2/ URLs are new to the browser, so its
// favicon cache does not get in the way.

import { createContext, useContext, useEffect, useSyncExternalStore } from "react"
import {
  NEW_LOGO_NEWMARK_ICONS,
  isNewLogoOn,
  newLogoCookieString,
  parseNewLogoParam,
} from "@/lib/new-logo-preview"

const NewLogoContext = createContext(false)

/** True when the new-logo preview is ON for this browser. OFF by default. */
export function useNewLogo(): boolean {
  return useContext(NewLogoContext)
}

const noopSubscribe = () => () => {}
const readOn = () => isNewLogoOn(document.cookie, window.location.search)
const serverOff = () => false

function swapIcons() {
  const head = document.head
  const set = (rel: string, href: string, sizes?: string) => {
    const link = document.createElement("link")
    link.rel = rel
    link.href = href
    if (sizes) link.setAttribute("sizes", sizes)
    if (rel === "icon") link.type = "image/png"
    link.dataset.afaNewlogo = "1"
    head.appendChild(link)
  }
  // Drop the current icons so the browser picks up the v2 ones.
  head.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]').forEach((l) => {
    if (!(l as HTMLLinkElement).dataset.afaNewlogo) l.remove()
  })
  if (head.querySelector('link[data-afa-newlogo="1"]')) return
  // Small-mark icon set (13 Dec, public/brand/newmark/), same files the
  // layout's inline script points the existing links at.
  set("icon", NEW_LOGO_NEWMARK_ICONS.favicon32, "32x32")
  set("icon", NEW_LOGO_NEWMARK_ICONS.favicon16, "16x16")
  set("apple-touch-icon", NEW_LOGO_NEWMARK_ICONS.appleTouch, "180x180")
}

export default function NewLogoProvider({ children }: { children: React.ReactNode }) {
  const on = useSyncExternalStore(noopSubscribe, readOn, serverOff)

  useEffect(() => {
    const p = parseNewLogoParam(window.location.search)
    if (p) document.cookie = newLogoCookieString(p)
  }, [])

  useEffect(() => {
    if (on) swapIcons()
  }, [on])

  return <NewLogoContext.Provider value={on}>{children}</NewLogoContext.Provider>
}
