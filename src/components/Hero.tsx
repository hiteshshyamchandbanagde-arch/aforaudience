"use client"

import Link from "next/link"
import PhotoCrossfadeBackdrop from "@/components/PhotoCrossfadeBackdrop"
import PhotoRotationDots from "@/components/PhotoRotationDots"
import { usePhotoRotation } from "@/hooks/usePhotoRotation"
import { useLocale } from "@/lib/i18n/translate"
import HeroEmphasis from "@/components/HeroEmphasis"
import { heroLiveTag } from "@/lib/live-cities"

/**
 * Full-bleed hero, per design.md "Four rooms, one house" (17 Aug) -
 * replaces the "Homepage V2" bento hero from PR #488 entirely. Crossfades
 * through real upcoming-show photography (not the Figma reference's
 * hardcoded Unsplash placeholders) via the shared Photo duotone
 * component. Rotation/fetch/pause logic lives in usePhotoRotation
 * (extracted GEN-2608-072) so the Artist landing page's hero reuses it
 * instead of duplicating the crossfade mechanics.
 */
// Room for HomeHeader, which floats over the hero at lg+ only (BUG-2612-058).
const DESKTOP_PADDING = "128px var(--afa-space-6) 72px" // token-ok(spacing-literal): 72px/128px used under 10 times, no exact token (GEN-2609-107)

export default function Hero({ liveCities }: { liveCities: string[] }) {
  const { t: tr } = useLocale()
  // Events copy A - cities with an upcoming APPROVED show, read on the
  // server (src/app/page.tsx). No tag at all when there are none.
  const liveTag = heroLiveTag(liveCities, { many: tr.homePage.heroLiveCities, one: tr.homePage.heroLiveInCity })
  const { photos, active, setActive, paused, setPaused, reduced } = usePhotoRotation()

  return (
    <section
      className="home-hero"
      style={{ position: "relative", width: "100%", overflow: "hidden", background: "var(--afa-surface-inverse)" }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <PhotoCrossfadeBackdrop photos={photos} active={active} />

      <div className="home-hero-inner" style={{ position: "relative", zIndex: 2, maxWidth: "1400px", margin: "0 auto", display: "flex", flexDirection: "column" }}>
        <div style={{ maxWidth: "760px" }}>
          {liveTag && (
            <div data-testid="hero-live-tag" style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-3)", marginBottom: "var(--afa-space-6)" }}>
              <span style={{ position: "relative", display: "flex", width: "8px", height: "8px" }}>
                <span style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "var(--afa-fill-solid)", opacity: 0.75, animation: reduced ? "none" : "heroPing 1.8s cubic-bezier(0,0,0.2,1) infinite" }} />
                <span style={{ position: "relative", width: "8px", height: "8px", borderRadius: "50%", background: "var(--afa-fill-solid)" }} />
              </span>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", fontWeight: 700, letterSpacing: "0.3em", textTransform: "uppercase", color: "var(--afa-amber)" }}>
                {liveTag}
              </span>
            </div>
          )}

          <h1 style={{ fontFamily: "var(--font-display)", fontSize: "clamp(40px, 8vw, 104px)", fontWeight: 500, lineHeight: 0.94, letterSpacing: "-0.02em", color: "var(--afa-text-primary)", margin: 0 }}>
            {tr.homePage.heroLine1Prefix}{tr.homePage.heroLine1Emphasis}<br />
            {tr.homePage.heroLine2}<HeroEmphasis style={{ fontWeight: 500 }}>{tr.homePage.heroLine3}</HeroEmphasis>
          </h1>

          <p style={{ marginTop: "26px", maxWidth: "560px", fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-lead)", lineHeight: 1.65, color: "var(--afa-text-primary)", opacity: 0.75 }}>{/* token-ok(spacing-literal): 26px used under 10 times, no exact token (GEN-2609-107) */}
            {tr.homePage.heroSubtitle}
          </p>

          <div style={{ marginTop: "34px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--afa-space-4)" }}>{/* token-ok(spacing-literal): 34px used under 10 times, no exact token (GEN-2609-107) */}
            <Link href="/events" style={{ display: "inline-flex", alignItems: "center", gap: "var(--afa-space-2)", background: "var(--afa-fill-solid)", color: "var(--afa-on-fill-solid)", padding: "var(--afa-space-14px) var(--afa-space-28px)", borderRadius: "var(--afa-radius-pill)", fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-title)", fontWeight: 700, textDecoration: "none" }}>
              {tr.homePage.ctaFindTonightsShow}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <Link href="/profile" style={{ display: "inline-flex", alignItems: "center", color: "var(--afa-text-primary)", padding: "var(--afa-space-14px) var(--afa-space-28px)", borderRadius: "var(--afa-radius-pill)", border: "1.5px solid var(--afa-tint-20)", fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-title)", fontWeight: 500, textDecoration: "none" }}>
              {tr.homePage.ctaImArtist}
            </Link>
          </div>
        </div>

        <PhotoRotationDots photos={photos} active={active} setActive={setActive} paused={paused} reduced={reduced} />
      </div>

      {/* BUG-2612-058 - the 128px top padding makes room for HomeHeader,
          which floats over the hero only at lg+ (it is display:none below
          1024px, where the in-flow MobileTopBar sits above the hero
          instead). On a phone that padding plus centring the copy in a
          100svh box left a ~220px empty dark block above the live tag,
          worse when no event has a poster and the backdrop is just the
          gradient. Below lg the hero now sizes to its content. */}
      <style>{`
        .home-hero, .home-hero-inner { min-height: 100svh; }
        .home-hero-inner { justify-content: center; padding: ${DESKTOP_PADDING}; }
        @media (max-width: 1023px) {
          .home-hero, .home-hero-inner { min-height: 0; }
          .home-hero-inner { justify-content: flex-start; padding: var(--afa-space-40px) var(--afa-space-6) var(--afa-space-56px); }
        }
        @keyframes heroPing {
          75%, 100% { transform: scale(2.4); opacity: 0; }
        }
      `}</style>
    </section>
  )
}
