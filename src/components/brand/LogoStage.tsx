"use client"

// The v2 logo in its layers (gold arch, curtains, three birds) with the
// wordmark, animated by logoStage.module.css. Ported from
// docs/brand/logo-animation-reference.html (approved by Hitesh, 6 Dec
// 2026). Used by the intro overlay (LogoIntro) and the loader
// (BrandLoader when the new-logo preview is ON).

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react"
import { NEW_LOGO_ASSETS } from "@/lib/new-logo-preview"
import s from "./logoStage.module.css"

export type LogoStageVersion = "open" | "spotlight" | "loader"

const WORD = "AforAudience"
const noopSubscribe = () => () => {}

// @property + conic-gradient masks draw the gold arch; without them the
// arch fades in instead (same fallback as the reference).
function supportsArchDraw(): boolean {
  if (typeof window === "undefined") return true
  const css = window.CSS
  return (
    typeof (window as unknown as { CSSPropertyRule?: unknown }).CSSPropertyRule !== "undefined" &&
    !!css?.supports &&
    (css.supports("mask-image", "conic-gradient(black 0deg,black 1deg)") ||
      css.supports("-webkit-mask-image", "conic-gradient(black 0deg,black 1deg)"))
  )
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

// Dust in the beam: half the particles and half the opacity of the first
// cut (Hitesh, 12 Dec: the logo is the hero). Fades in with the beam (0.9 s).
const DUST_COUNT = 23
const DUST_ALPHA = 0.5
const DUST_FADE_IN_S = 0.9

/** Dust in the spotlight: a canvas loop that pauses while the tab is hidden and stops on unmount. */
function useDust(ref: React.RefObject<HTMLCanvasElement | null>, active: boolean, beamX: number) {
  useEffect(() => {
    const c = ref.current
    if (!active || !c || prefersReducedMotion()) return
    const x = c.getContext("2d")
    if (!x) return
    const colour = getComputedStyle(c).getPropertyValue("--afa-amber").trim() || "currentColor"
    const ps = Array.from({ length: DUST_COUNT }, () => ({
      u: Math.random(),
      v: Math.random(),
      r: 0.4 + Math.random() * 1.4,
      sp: 0.012 + Math.random() * 0.03,
      ph: Math.random() * 6.28,
    }))
    const t0 = performance.now()
    let last = t0
    let raf = 0
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = c.clientWidth
      const h = c.clientHeight
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (w && h) {
        if (c.width !== Math.round(w * dpr)) {
          c.width = Math.round(w * dpr)
          c.height = Math.round(h * dpr)
        }
        x.setTransform(dpr, 0, 0, dpr, 0, 0)
        x.clearRect(0, 0, w, h)
        const age = (now - t0) / 1000
        const fadeIn = Math.min(1, Math.max(0, (age - DUST_FADE_IN_S) / 0.6))
        if (fadeIn) {
          x.fillStyle = colour
          for (const p of ps) {
            p.v -= p.sp * dt
            p.ph += dt * 1.3
            if (p.v < 0) {
              p.v = 1
              p.u = Math.random()
            }
            const spread = 0.12 + p.v * 0.28
            const cx = (w * beamX) / 100 + (p.u - 0.5) * 2 * spread * w * (w > h ? 0.5 : 1) + Math.sin(p.ph) * 4
            const cy = p.v * h
            x.globalAlpha = DUST_ALPHA * fadeIn * (0.25 + 0.45 * Math.sin(p.ph * 0.7) ** 2) * (1 - p.v * 0.4)
            x.beginPath()
            x.arc(cx, cy, p.r, 0, 6.283)
            x.fill()
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    const start = () => {
      if (!raf && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }
    const onVis = () => (document.hidden ? stop() : start())
    document.addEventListener("visibilitychange", onVis)
    start()
    return () => {
      document.removeEventListener("visibilitychange", onVis)
      stop()
    }
  }, [ref, active, beamX])
}

export default function LogoStage({
  version,
  side = false,
  play,
  dust = false,
  loaderText,
  className,
  style,
}: {
  version: LogoStageVersion
  /** Side-by-side lockup (desktop) instead of stacked (phone). */
  side?: boolean
  play: boolean
  dust?: boolean
  loaderText?: string
  className?: string
  style?: CSSProperties
}) {
  const canDraw = useSyncExternalStore(noopSubscribe, supportsArchDraw, () => true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const beamX = side ? 34 : 50
  useDust(canvas, dust && play, beamX)

  const cls = [
    s.stage,
    side ? s.side : "",
    version === "spotlight" ? s.spotlight : "",
    version === "loader" ? s.loader : "",
    canDraw ? "" : s.nomask,
    play ? s.play : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ")

  const vars = {
    "--bx": `${beamX}%`,
    "--afa-logo-base": `url(${NEW_LOGO_ASSETS.base})`,
    ...style,
  } as CSSProperties
  const glowVars = (side ? { "--gx": "34%", "--gy": "50%" } : { "--gy": "36%" }) as unknown as CSSProperties

  return (
    <div className={cls} style={vars} data-logo-version={version}>
      {version !== "loader" && <div className={s.haze} data-testid="logo-intro-haze" />}
      <div className={s.beam} />
      <div className={s.glow} style={glowVars} />
      {dust && <canvas ref={canvas} className={s.dust} />}
      <div className={s.lock}>
        <div className={s.mark}>
          {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
          <img className={s.cur} src={NEW_LOGO_ASSETS.curtain} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
          <img className={s.gold} src={NEW_LOGO_ASSETS.gold} alt="" />
          <div className={s.sheen} />
          <div className={s.shimmer} />
          {NEW_LOGO_ASSETS.birds.map((src, i) => (
            <div key={src} className={`${s.bird} ${[s.b1, s.b2, s.b3][i]}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
              <img src={src} alt="" />
            </div>
          ))}
        </div>
        <div className={s.words}>
          {version !== "loader" && (
            <>
              <div className={s.name} aria-label={WORD} role="img" data-testid="logo-intro-wordmark">
                {[...WORD].map((ch, i) => (
                  <span key={i} className={i === 0 ? s.t : undefined} style={{ "--i": i } as CSSProperties} aria-hidden="true">
                    {ch}
                  </span>
                ))}
              </div>
              <div className={s.tag} data-testid="logo-intro-tagline">Where Art Finds Its Crowd</div>
            </>
          )}
          {version === "loader" && <div className={s.ltxt}>{loaderText}</div>}
        </div>
      </div>
    </div>
  )
}

export { prefersReducedMotion }
