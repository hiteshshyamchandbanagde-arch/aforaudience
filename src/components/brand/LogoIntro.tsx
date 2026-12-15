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
// Sound (GEN-2612-003, 15 Dec): muted by default and the MP3 is not
// fetched until wanted. The speaker button next to Skip turns it on and
// replays the intro once from the start with sound (the hit is early);
// the choice is kept in localStorage (afa_logo_intro_sound). Audio starts
// logoIntroSoundOffsetMs() after the animation, never delays the intro,
// rings out after a natural close and stops at once on Skip, Esc, a tap,
// mute, pagehide, a hidden tab or unmount. Reduced motion: no sound.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import Button from "@/components/ui/Button"
import LogoStage, { prefersReducedMotion } from "@/components/brand/LogoStage"
import {
  LOGO_INTRO_FADE_MS,
  LOGO_INTRO_HARD_CAP_MS,
  LOGO_INTRO_SESSION_KEY,
  LOGO_INTRO_SOUND_KEY,
  LOGO_INTRO_SOUND_SRC,
  NEW_LOGO_ASSETS,
  isNewLogoOn,
  logoIntroCloseAfterMs,
  logoIntroSoundOffsetMs,
  logoIntroVersion,
  parseLogoIntroSound,
  shouldShowLogoIntro,
} from "@/lib/new-logo-preview"
import s from "./logoStage.module.css"

// Fade-out length and the hard cap from mount to the start of the fade,
// so the overlay is fully gone within 5 s whatever happens.
const FADE_MS = LOGO_INTRO_FADE_MS
const HARD_CAP_MS = LOGO_INTRO_HARD_CAP_MS
// Longest wait for the artwork before the animation starts anyway.
const PRELOAD_WAIT_MS = 600

type Decision = { show: boolean; phone: boolean; reduced: boolean; soundPref: "on" | "off" }
const NO_INTRO: Decision = { show: false, phone: false, reduced: false, soundPref: "off" }

function readSoundPref(): "on" | "off" {
  try {
    return parseLogoIntroSound(localStorage.getItem(LOGO_INTRO_SOUND_KEY))
  } catch {
    return "off"
  }
}
function writeSoundPref(v: "on" | "off") {
  try {
    localStorage.setItem(LOGO_INTRO_SOUND_KEY, v)
  } catch {
    // private mode: the choice is not remembered, which is harmless
  }
}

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
  decided = {
    show,
    phone: !window.matchMedia("(min-width: 760px)").matches,
    reduced: prefersReducedMotion(),
    soundPref: show ? readSoundPref() : "off",
  }
  return decided
}
const noopSubscribe = () => () => {}
const serverDecision = () => NO_INTRO

function hideCover() {
  const cover = document.getElementById("afa-logo-cover")
  if (cover) cover.style.display = "none"
}

// Same look as Skip: 44 px minimum, cream outline on the dark stage.
const INTRO_BUTTON_STYLE = { minHeight: "44px", minWidth: "44px", color: "var(--afa-cream)", borderColor: "var(--afa-cream)" }

/** Speaker icon: waves when sound is on, a cross when it is off. */
function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4z" />
      {on ? (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      ) : (
        <path d="m16 9 6 6m0-6-6 6" />
      )}
    </svg>
  )
}

export default function LogoIntro() {
  const { show, phone, reduced, soundPref } = useSyncExternalStore(noopSubscribe, decide, serverDecision)
  const [phase, setPhase] = useState<"show" | "out" | "done">("show")
  const [play, setPlay] = useState(false)
  // Bumped to remount the stage, which restarts its CSS animation (sound-on replay).
  const [runKey, setRunKey] = useState(0)
  const [soundOn, setSoundOn] = useState(soundPref === "on" && !reduced)
  const skipWrap = useRef<HTMLDivElement>(null)
  const restore = useRef<(() => void) | null>(null)
  const closing = useRef(false)
  const timers = useRef<number[]>([])
  const started = useRef(false)
  const animStart = useRef(0)
  const audio = useRef<HTMLAudioElement | null>(null)
  const audioTimer = useRef(0)
  const replayed = useRef(false)
  const version = logoIntroVersion(phone)

  const close = useCallback(() => {
    if (closing.current) return
    closing.current = true
    setPhase("out")
    window.setTimeout(() => setPhase("done"), FADE_MS)
  }, [])

  const stopSound = useCallback(() => {
    window.clearTimeout(audioTimer.current)
    const a = audio.current
    if (!a) return
    a.pause()
    try {
      a.currentTime = 0
    } catch {
      // not loaded yet: nothing to rewind
    }
  }, [])

  // Skip, Esc or a tap: the sound stops at once (a natural close lets it ring out).
  const dismiss = useCallback(() => {
    stopSound()
    close()
  }, [stopSound, close])

  // One element per intro, created only when sound is wanted (that is
  // when the MP3 is first fetched), so two copies can never play.
  const getAudio = useCallback(() => {
    if (!audio.current) {
      const a = new Audio()
      a.preload = "auto"
      a.loop = false
      a.src = LOGO_INTRO_SOUND_SRC
      audio.current = a
    }
    return audio.current
  }, [])

  // Starts the sound so it lines up with the animation (logoIntroSoundOffsetMs()
  // after animStart). Called from the tap handler, play() runs inside the
  // gesture (iOS Safari): before the offset it plays muted and is rewound
  // and unmuted when the offset is reached. A rejected play() just turns
  // the button off: no error, no stored-choice change, no delay.
  const startSound = useCallback(
    (gesture: boolean) => {
      const a = getAudio()
      window.clearTimeout(audioTimer.current)
      // AbortError only means our own pause() interrupted a pending play
      // (a quick mute/unmute): not a block, so the button keeps its state.
      const fail = (e: unknown) => {
        if ((e as { name?: string } | null)?.name === "AbortError") return
        if (audio.current === a) setSoundOn(false)
      }
      const at = performance.now() - animStart.current - logoIntroSoundOffsetMs()
      const go = () => {
        try {
          a.currentTime = 0
        } catch {
          // not loaded yet: it starts at 0 anyway
        }
        a.muted = false
        if (a.paused) a.play()?.catch(fail)
      }
      if (at >= 0) {
        try {
          a.currentTime = at / 1000
        } catch {
          // not loaded yet
        }
        a.muted = false
        a.play()?.catch(fail)
        return
      }
      if (gesture) {
        a.pause()
        a.muted = true
        a.play()?.catch(fail)
      }
      audioTimer.current = window.setTimeout(go, -at)
    },
    [getAudio],
  )

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
  }, [])

  // Animation start: arms its close timer. The hard cap counts from mount,
  // except on the sound-on replay, where it restarts from the tap.
  const begin = useCallback(
    (fromTap: boolean) => {
      started.current = true
      animStart.current = performance.now()
      if (fromTap) {
        clearTimers()
        timers.current.push(window.setTimeout(close, HARD_CAP_MS))
      }
      timers.current.push(window.setTimeout(close, logoIntroCloseAfterMs(version, reduced)))
    },
    [clearTimers, close, version, reduced],
  )

  const toggleSound = useCallback(() => {
    if (closing.current) return
    if (soundOn) {
      stopSound()
      setSoundOn(false)
      writeSoundPref("off")
      return
    }
    setSoundOn(true)
    writeSoundPref("on")
    if (!replayed.current) {
      // Once per intro: replay from the start so the early hit is heard.
      replayed.current = true
      begin(true)
      setPlay(true)
      setRunKey((k) => k + 1)
    }
    startSound(true)
  }, [soundOn, stopSound, begin, startSound])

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
    skipWrap.current?.querySelector<HTMLElement>('[data-testid="logo-intro-skip"]')?.focus()
    restore.current = () => {
      restore.current = null
      document.body.style.overflow = prevOverflow
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus()
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss()
    }
    document.addEventListener("keydown", onKey)
    const onHidden = () => {
      if (document.hidden) stopSound()
    }
    document.addEventListener("visibilitychange", onHidden)
    window.addEventListener("pagehide", stopSound)

    timers.current.push(window.setTimeout(close, HARD_CAP_MS))
    const start = () => {
      if (started.current) return
      begin(false)
      setPlay(true)
      // Remembered "on": try with sound by itself (no gesture, may be blocked).
      if (soundPref === "on" && !reduced) {
        setSoundOn(true)
        startSound(false)
      }
    }
    const localTimers: number[] = []
    if (reduced) {
      localTimers.push(window.setTimeout(start, 0))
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
      localTimers.push(window.setTimeout(start, PRELOAD_WAIT_MS))
    }

    return () => {
      localTimers.forEach((t) => window.clearTimeout(t))
      clearTimers()
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("visibilitychange", onHidden)
      window.removeEventListener("pagehide", stopSound)
      stopSound()
      audio.current = null
      started.current = false
      restore.current?.()
    }
    // The intro runs once per mount; the callbacks and decision are stable for it.
  }, [show, close, dismiss, stopSound, begin, startSound, clearTimers, soundPref, reduced])

  if (!show || phase === "done") return null

  return (
    <div
      className={`${s.overlay} ${phase === "out" ? s.out : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="AforAudience intro"
      data-testid="logo-intro"
      onClick={dismiss}
    >
      <LogoStage key={runKey} version={version} side={!phone} play={play} dust />
      <div className={s.skip} ref={skipWrap}>
        {!reduced && (
          <Button
            variant="outline"
            size="pill-sm"
            type="button"
            aria-pressed={soundOn}
            aria-label={soundOn ? "Turn sound off" : "Turn sound on"}
            onClick={(e) => {
              e.stopPropagation()
              toggleSound()
            }}
            data-testid="logo-intro-sound"
            style={INTRO_BUTTON_STYLE}
          >
            <SpeakerIcon on={soundOn} />
          </Button>
        )}
        <Button
          variant="outline"
          size="pill-sm"
          onClick={(e) => {
            e.stopPropagation()
            dismiss()
          }}
          data-testid="logo-intro-skip"
          style={INTRO_BUTTON_STYLE}
        >
          Skip
        </Button>
      </div>
    </div>
  )
}
