"use client"

// Full-screen v2 logo intro, shown when the new logo is ON (the default
// since 13 Dec; OFF with ?newlogo=0), once per browser session, on the first page load.
//   Phone (< 760 px): "spotlight" (House lights down), stacked lockup.
//   Desktop:          "open", the same sequence, side-by-side lockup.
// Lit theatre -> house lights down (lamp beam) -> gold outline -> colour +
// ring -> wordmark/tagline -> birds lift off (Gemini reference, 12 Dec)
// (LOGO_INTRO_SEQUENCE_MS), then fades out (~0.4 s) by ~3 s. Skip button (44 px), Esc and a tap
// anywhere also skip. Body scroll is locked while it shows and focus is
// returned after. Reduced motion: the finished lockup for ~1 s, then the
// fade. Never shown under automation (navigator.webdriver) unless the
// URL has intro=force, and never blocks the page for more than 5 s.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import Button from "@/components/ui/Button"
import LogoStage, { prefersReducedMotion } from "@/components/brand/LogoStage"
import {
  LOGO_INTRO_FADE_MS,
  LOGO_INTRO_HARD_CAP_MS,
  LOGO_INTRO_SESSION_KEY,
  NEW_LOGO_ASSETS,
  isNewLogoOn,
  logoIntroCloseAfterMs,
  logoIntroVersion,
  shouldShowLogoIntro,
} from "@/lib/new-logo-preview"
import s from "./logoStage.module.css"

// Fade-out length and the hard cap from mount to the start of the fade,
// so the overlay is fully gone within 5 s whatever happens.
const FADE_MS = LOGO_INTRO_FADE_MS
const HARD_CAP_MS = LOGO_INTRO_HARD_CAP_MS
// Longest wait for the artwork before the animation starts anyway.
const PRELOAD_WAIT_MS = 600

type Decision = { show: boolean; phone: boolean }
const NO_INTRO: Decision = { show: false, phone: false }

// Decided once per page load and then kept, so writing the "seen" flag
// to sessionStorage never unmounts the intro that is showing.
let decided: Decision | null = null
function decide(): Decision {
  if (decided) return decided
  let seen = false
  try {
    seen = sessionStorage.getItem(LOGO_INTRO_SESSION_KEY) === "1"
  } catch {
    seen = false
  }
  const show = shouldShowLogoIntro({
    on: isNewLogoOn(document.cookie, window.location.search),
    webdriver: !!navigator.webdriver,
    search: window.location.search,
    seenThisSession: seen,
  })
  decided = { show, phone: !window.matchMedia("(min-width: 760px)").matches }
  return decided
}
const noopSubscribe = () => () => {}
const serverDecision = () => NO_INTRO

function hideCover() {
  const cover = document.getElementById("afa-logo-cover")
  if (cover) cover.style.display = "none"
}

export default function LogoIntro() {
  const { show, phone } = useSyncExternalStore(noopSubscribe, decide, serverDecision)
  const [phase, setPhase] = useState<"show" | "out" | "done">("show")
  const [play, setPlay] = useState(false)
  const skipWrap = useRef<HTMLDivElement>(null)
  const restore = useRef<(() => void) | null>(null)
  const closing = useRef(false)
  const version = logoIntroVersion(phone)

  const close = useCallback(() => {
    if (closing.current) return
    closing.current = true
    setPhase("out")
    window.setTimeout(() => setPhase("done"), FADE_MS)
  }, [])

  // Faded out: give the page its scroll and focus back.
  useEffect(() => {
    if (phase === "done") restore.current?.()
  }, [phase])

  // Decided "no intro": take down the pre-hydration cover at once.
  useEffect(() => {
    if (!show) hideCover()
  }, [show])

  useEffect(() => {
    if (!show) return
    try {
      sessionStorage.setItem(LOGO_INTRO_SESSION_KEY, "1")
    } catch {
      // private mode: the intro may play again, which is harmless
    }
    hideCover()
    const prevOverflow = document.body.style.overflow
    const prevFocus = document.activeElement as HTMLElement | null
    document.body.style.overflow = "hidden"
    skipWrap.current?.querySelector("button")?.focus()
    restore.current = () => {
      restore.current = null
      document.body.style.overflow = prevOverflow
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    document.addEventListener("keydown", onKey)

    const timers: number[] = [window.setTimeout(close, HARD_CAP_MS)]
    const reduced = prefersReducedMotion()
    let started = false
    const start = () => {
      if (started) return
      started = true
      setPlay(true)
      timers.push(window.setTimeout(close, logoIntroCloseAfterMs(version, reduced)))
    }
    if (reduced) {
      timers.push(window.setTimeout(start, 0))
    } else {
      const srcs = [NEW_LOGO_ASSETS.theatreLit, NEW_LOGO_ASSETS.stageDark, NEW_LOGO_ASSETS.gold, NEW_LOGO_ASSETS.curtain, NEW_LOGO_ASSETS.base, ...NEW_LOGO_ASSETS.birds]
      Promise.all(
        srcs.map(
          (src) =>
            new Promise<void>((resolve) => {
              const img = new Image()
              img.onload = img.onerror = () => resolve()
              img.src = src
            }),
        ),
      ).then(start)
      timers.push(window.setTimeout(start, PRELOAD_WAIT_MS))
    }

    return () => {
      timers.forEach((t) => window.clearTimeout(t))
      document.removeEventListener("keydown", onKey)
      restore.current?.()
    }
    // The intro runs once per mount; `close` and `version` are stable for it.
  }, [show, close, version])

  if (!show || phase === "done") return null

  return (
    <div
      className={`${s.overlay} ${phase === "out" ? s.out : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="AforAudience intro"
      data-testid="logo-intro"
      onClick={close}
    >
      <LogoStage version={version} side={!phone} play={play} dust />
      <div className={s.skip} ref={skipWrap}>
        <Button
          variant="outline"
          size="pill-sm"
          onClick={(e) => {
            e.stopPropagation()
            close()
          }}
          data-testid="logo-intro-skip"
          style={{ minHeight: "44px", minWidth: "44px", color: "var(--afa-cream)", borderColor: "var(--afa-cream)" }}
        >
          Skip
        </Button>
      </div>
    </div>
  )
}
