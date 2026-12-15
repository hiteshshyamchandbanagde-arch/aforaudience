"use client"

// The v2 logo in its layers (gold arch, curtains, three birds) with the
// wordmark, animated by logoStage.module.css. Ported from
// docs/brand/logo-animation-reference.html (approved by Hitesh, 6 Dec
// 2026). Used by the intro overlay (LogoIntro) and the loader
// (BrandLoader when the new logo is ON, the default).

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

// Dust in the beam, matched to the Gemini reference (12 Dec): few, small,
// slow gold specks, inside the narrow lamp beam only. Fades in as the
// house lights go down (0.6 s).
const DUST_COUNT = 14
const DUST_ALPHA = 0.55
const DUST_FADE_IN_S = 0.6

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
      r: 0.3 + Math.random() * 0.8,
      sp: 0.008 + Math.random() * 0.016,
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
            // The beam is ~2.5% of the height wide at the lamp and ~22% at the
            // floor (half-widths, in units of the stage height).
            const spread = (0.012 + p.v * 0.1) * h
            const cx = (w * beamX) / 100 + (p.u - 0.5) * 2 * spread + Math.sin(p.ph) * 2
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
    "--afa-intro-lit": `url(${NEW_LOGO_ASSETS.theatreLit})`,
    "--afa-intro-dark": `url(${NEW_LOGO_ASSETS.stageDark})`,
    ...style,
  } as CSSProperties
  const glowVars = (side ? { "--gx": "34%", "--gy": "50%" } : { "--gy": "36%" }) as unknown as CSSProperties

  return (
    <div className={cls} style={vars} data-logo-version={version}>
      {version !== "loader" && (
        <>
          {/* Lit theatre (0-0.6 s), then the dark stage with the lamp and its narrow beam. */}
          <div className={s.haze} data-testid="logo-intro-haze" />
          <div className={s.dark} data-testid="logo-intro-stage" />
          <div className={s.seats} />
        </>
      )}
      <div className={s.glow} style={glowVars} />
      {dust && <canvas ref={canvas} className={s.dust} />}
      <div className={s.lock}>
        <div className={s.mark}>
          {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
          <img className={s.cur} src={NEW_LOGO_ASSETS.curtain} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
          <img className={s.gold} src={NEW_LOGO_ASSETS.gold} alt="" />
          {version !== "loader" && (
            // Thin gold ring, intro only (decorative; the mark itself is untouched).
            <svg className={s.ring} viewBox="0 0 100 100" aria-hidden="true" data-testid="logo-intro-ring">
              <circle cx="50" cy="50" r="49" pathLength="100" />
            </svg>
          )}
          <div className={s.sheen} />
          <div className={s.shimmer} />
          {NEW_LOGO_ASSETS.birds.map((src, i) => (
            <div key={src} className={`${s.bird} ${[s.b1, s.b2, s.b3][i]}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- layered animation artwork, temporary preview files */}
              <img src={src} alt="" />
            </div>
          ))}
          {version !== "loader" &&
            // Extra birds that fly off up-right at the end (reference frame-6).
            [0, 2].map((i) => (
              <div key={i} className={`${s.fly} ${i ? s.fly2 : s.fly1}`} style={{ backgroundImage: `url(${NEW_LOGO_ASSETS.birds[i]})` }} />
            ))}
        </div>
        <div className={s.words}>
          {version !== "loader" && (
            <>
              <div className={s.name} aria-label={WORD} role="img" data-testid="logo-intro-wordmark">
                {[...WORD].map((ch, i) => (
                  <span key={i} className={i === 0 ? s.t : i < 4 ? s.f : undefined} style={{ "--i": i } as CSSProperties} aria-hidden="true">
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
