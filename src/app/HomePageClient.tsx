"use client"
import { useEffect, useState } from "react";
import Link from "next/link";
import HomeHeader from "@/components/HomeHeader";
import Hero from "@/components/Hero";
import FourRooms from "@/components/FourRooms";
import PlatformGrowthStrip from "@/components/PlatformGrowthStrip";
import Ledger from "@/components/Ledger";
import { TYPE_META, LineupChips, CompetitionBadge, eventPriceLabel, type EventItem } from "@/components/EventCard";
import { soonEyebrowKind } from "@/lib/home-soon";
import Photo from "@/components/Photo";
import { useLocale } from "@/lib/i18n/translate";
import { useFlag } from "@/lib/use-flags";
import NewLogoMark from "@/components/brand/NewLogoMark";

// Real Unsplash photos (Unsplash License, verified per-photo - see
// public/images/event-fallbacks/ for the source IDs) standing in for a
// no-posterImage event, one per type. Downloaded rather than hotlinked
// (BUG-2608-079's failure mode) and sized at 2600px wide so a single
// fixed <img> (Photo.tsx has no srcset) still covers the largest bento
// slot's actual rendered size at 2x DPR - the "strip" tile is ~1288px
// CSS-wide, so it needs ~2576px at retina; see the other two sizes'
// math below in BentoTile. Rendered through the same Photo component
// (and its already-correct grayscale+contrast+brightness+amber-multiply
// duotone) real posters use - this is a source swap, not a new visual
// treatment. Homepage-only: EventCard.tsx's IllustratedEventFallback
// (events listing/detail hero) is untouched.
const EVENT_FALLBACK_PHOTOS: Record<string, string> = {
  OPEN_MIC: "/images/event-fallbacks/open-mic.jpg",
  STAND_UP: "/images/event-fallbacks/stand-up.jpg",
  POETRY: "/images/event-fallbacks/poetry.jpg",
  THEATER: "/images/event-fallbacks/theater.jpg",
  LINEUP: "/images/event-fallbacks/lineup.jpg",
}

// "Happening soon" bento tile - 3 size variants (large/medium/strip), per
// the V2 spec's bento mosaic layout. Distinct from the events-listing
// EventCard (full-bleed poster style vs. badge card), but reuses the same
// EventItem shape, TYPE_META fallback tile, Photo duotone, and
// LineupChips - no need to duplicate that data/visual logic a third time.
function BentoTile({ event, size }: { event: EventItem; size: "large" | "medium" | "strip" }) {
  const { t: tr } = useLocale()
  const meta = TYPE_META[event.type] || TYPE_META.OPEN_MIC
  const typeKey = (event.type in TYPE_META ? event.type : "OPEN_MIC") as keyof typeof tr.eventTypes
  const typeLabel = tr.eventTypes[typeKey]
  const height = size === "large" ? "440px" : size === "medium" ? "210px" : "220px";
  const titleSize = size === "large" ? "28px" : size === "strip" ? "24px" : "18px";
  // BUG-2608-079 - a dead posterImage URL previously left Photo rendering
  // a broken <img>. Falls back to this tile's stock-photo state below,
  // not a new pattern.
  const [photoFailed, setPhotoFailed] = useState(false)
  const usingFallbackPhoto = !event.posterImage || photoFailed
  const fallbackPhoto = EVENT_FALLBACK_PHOTOS[event.type] || EVENT_FALLBACK_PHOTOS.OPEN_MIC

  return (
    <Link
      href={`/events/${event.id}`}
      style={{
        position: "relative",
        display: "block",
        height,
        borderRadius: "var(--afa-radius-xl)",
        overflow: "hidden",
        background: meta.color,
        textDecoration: "none",
      }}
    >
      {!usingFallbackPhoto ? (
        <Photo src={event.posterImage} alt={event.title} onError={() => setPhotoFailed(true)} />
      ) : (
        // Real photo (Unsplash, licensed - see EVENT_FALLBACK_PHOTOS above),
        // not an illustration - reuses Photo's existing duotone treatment
        // rather than a bespoke one so it reads identically to a real
        // poster. The "Illustrative" chip below is what keeps it from
        // being mistaken for this specific event's actual photo.
        <Photo src={fallbackPhoto} alt={typeLabel} />
      )}
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(10,10,10,0) 40%, var(--afa-scrim-strong) 100%)" }} />{/* token-ok(rgb-rgba-literal): transparent end of an image fade, structural */}
      {/* B9-7 (23 Dec) - label and text share one flex column: the label sits on
          top, the text block at the bottom, so on a short tile (390/360, long
          city) they can never overlap and the label is never cut at the edge. */}
      <div data-afa-bento-content style={{ position: "absolute", top: "16px", left: size === "strip" ? "28px" : "20px", right: "20px", bottom: "20px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "var(--afa-space-2)", minWidth: 0 }}>
        {usingFallbackPhoto && (
          <span
            data-afa-bento-illustrative
            style={{
              alignSelf: "flex-start",
              flexShrink: 0,
              maxWidth: "100%",
              boxSizing: "border-box",
              whiteSpace: "nowrap",
              display: "inline-flex",
              background: "var(--afa-scrim)",
              backdropFilter: "blur(4px)",
              padding: "5px 9px", // token-ok(spacing-literal): 5px/9px odd value, no exact token (GEN-2609-107)
              borderRadius: "var(--afa-radius-xs)",
              fontFamily: "var(--font-mono)",
              fontSize: "var(--afa-text-caption)",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--afa-amber)",
            }}
          >
            {tr.homePage.bentoIllustrativeLabel}
          </span>
        )}
        <div data-afa-bento-text style={{ marginTop: "auto", minWidth: 0 }}>
        <div data-afa-bento-category style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--afa-amber)", marginBottom: "var(--afa-space-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {typeLabel} · {event.venueLost ? <span data-afa-bento-venue-change>{tr.eventsPage.venueChangeInProgress}</span> : event.venue ? event.venue.city : tr.eventsPage.venueTBD}
        </div>
        {event.isCompetitionShow && <CompetitionBadge style={{ marginBottom: "var(--afa-space-2)" }} />}
        <div style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: titleSize, lineHeight: 1.05, letterSpacing: "-0.02em", color: "var(--afa-text-primary)", marginBottom: "var(--afa-space-10px)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
          {event.title}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--afa-space-3)" }}>
          <LineupChips lineup={event.lineup} size={24} />
          <span data-afa-avoid="" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-small)", color: "var(--afa-text-soft)" }}>
            {eventPriceLabel(event, tr)}
          </span>
        </div>
      </div>
      </div>
    </Link>
  )
}

// Events copy A - the homepage body; src/app/page.tsx (a Server
// Component) reads the hero's live cities and passes them in.
export default function HomePageClient({ liveCities }: { liveCities: string[] }) {
  // GEN-2612-009 - footer "Help & FAQ" only while FLAG_FAQ is on. Read at
  // runtime (/api/flags): this page is prerendered, a server prop would
  // freeze the flag at build time.
  const faqOn = useFlag("faq");
  const { t: tr } = useLocale()

  // GEN-2609-017 (8 Sep, reverses GEN-2609-014 same-day): Hitesh's
  // explicit instruction overrides the "no mobile homepage" reading of
  // Figma v2 - homepage stays the default landing page on every
  // viewport, in sync with desktop, with the same global tab bar other
  // routes get (see MobileTabBar.tsx's GLOBAL_TAB_ROOTS - '/' added
  // there, no tab highlighted since none of the 4 hrefs match). Tapping
  // the AforAudience wordmark already links here (SiteNav.tsx / this
  // page's own HomeHeader both href="/"), so no separate change needed
  // for that part of the instruction. Flagged: this is a real nav
  // decision made in chat rather than Figma Make first, per Hitesh's
  // direct instruction - logged as an explicit exception, not a
  // precedent for skipping Figma on future nav changes.

  // "Happening soon" bento mosaic (V2 spec) - top 4 upcoming events across
  // all cities. Same /api/events call the events listing page already
  // makes; this is a lightweight homepage teaser, not the full
  // filter/sort/pagination experience that page owns.
  const [bentoEvents, setBentoEvents] = useState<EventItem[]>([])
  useEffect(() => {
    fetch("/api/events")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: EventItem[]) => {
        const now = Date.now() - 24 * 60 * 60 * 1000
        setBentoEvents(data.filter((e) => new Date(e.date).getTime() >= now).slice(0, 4))
      })
      .catch(() => {})
  }, [])

  return (
    <main className="min-h-screen" style={{ position: "relative", background: "var(--afa-surface-page)", color: "var(--afa-text-primary)", fontFamily: "var(--font-display)" }}>

      <HomeHeader />

      <Hero liveCities={liveCities} />

      {/* HAPPENING SOON — bento mosaic (V2 spec). Sits directly below the
          "Four rooms, one house" hero (design.md, 17 Aug) now instead of
          the bento hero it used to pair with visually - kept in place per
          brief (out of scope to redesign here), may read as a slightly
          disconnected transition until it's folded into a later pass. */}
      {bentoEvents.length > 0 && (
        <section style={{ maxWidth: "1360px", margin: "0 auto", padding: "var(--afa-space-6) var(--afa-space-36px) var(--afa-space-56px)" }}>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: "var(--afa-space-5)" }}>
            <div>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", letterSpacing: "0.2em", textTransform: "uppercase", color: "var(--afa-amber)", marginBottom: "var(--afa-space-2)" }}>
                {soonEyebrowKind(bentoEvents.map((e) => e.date)) === "thisWeek" ? tr.homePage.happeningSoonEyebrow : tr.homePage.comingUpEyebrow}
              </div>
              <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "var(--afa-text-page-title)", color: "var(--afa-text-primary)" }}>
                {tr.homePage.happeningSoonTitle}
              </h2>
            </div>
            <Link href="/events" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--afa-amber)", textDecoration: "none" }}>
              {tr.homePage.happeningSoonAll}
            </Link>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: bentoEvents.length > 1 ? "3fr 2fr" : "1fr", gap: "var(--afa-space-3)" }}>
            <BentoTile event={bentoEvents[0]} size="large" />
            {bentoEvents.length > 1 && (
              <div style={{ display: "grid", gap: "var(--afa-space-3)" }}>
                {bentoEvents[1] && <BentoTile event={bentoEvents[1]} size="medium" />}
                {bentoEvents[2] && <BentoTile event={bentoEvents[2]} size="medium" />}
              </div>
            )}
          </div>
          {bentoEvents[3] && (
            <div style={{ marginTop: "var(--afa-space-3)" }}>
              <BentoTile event={bentoEvents[3]} size="strip" />
            </div>
          )}
        </section>
      )}

      {/* ZERO-COMMISSION PROMISE (V2 spec) - Ledger extracted to
          src/components/Ledger.tsx (GEN-2608-072) so the Artist landing
          page's expanded "honest money" section reuses the same stat
          cards/breakdown/disclaimer instead of a parallel copy. */}
      <section style={{ maxWidth: "1360px", margin: "0 auto", padding: "0 var(--afa-space-36px) var(--afa-space-56px)" }}>
        <Ledger eyebrow={tr.homePage.feePromiseEyebrow} headline={tr.homePage.feePromiseHeadline} />
      </section>

      <FourRooms />

      <PlatformGrowthStrip />

      {/* FOOTER */}
      <footer style={{ background: "var(--afa-surface-inverse)", color: "var(--afa-text-primary)", padding: "var(--afa-space-64px) var(--afa-space-48px) var(--afa-space-32px)" }}>
        <div style={{ maxWidth: "1360px", margin: "0 auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "var(--afa-space-48px)", marginBottom: "var(--afa-space-48px)" }}>
            <div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-heading)", fontWeight: 700, color: "var(--afa-text-primary)", marginBottom: "var(--afa-space-3)" }}>
                <NewLogoMark spot="footer" />
                <span style={{ color: "var(--afa-brand-mark)" }}>A</span>forAudience
              </div>
              <p style={{ fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-muted)", lineHeight: 1.65, maxWidth: "280px" }}>
                {tr.homePage.footerTagline}
              </p>
            </div>
            {[
              {
                title: tr.homePage.footerColPlatform,
                links: [
                  { label: tr.homePage.footerBrowseEvents, href: "/events" },
                  { label: tr.homePage.footerFindArtists, href: "/artists" },
                  { label: tr.homePage.footerExploreVenues, href: "/venues" },
                  { label: tr.homePage.footerLivestreams, href: "/livestreams" },
                ],
              },
              {
                title: tr.homePage.footerColJoinAs,
                links: [
                  { label: tr.roles.ARTIST, href: "/register?role=artist" },
                  { label: tr.roles.ORGANISER, href: "/register?role=organiser" },
                  { label: tr.roles.VENUE_OWNER, href: "/register?role=venue" },
                  { label: tr.roles.AUDIENCE, href: "/register" },
                ],
              },
              {
                title: tr.homePage.footerColCompany,
                links: [
                  { label: tr.homePage.footerAboutUs, href: "/about" },
                  { label: tr.homePage.footerBlog, href: "/blog" },
                  { label: tr.homePage.footerCareers, href: "/careers" },
                  { label: tr.homePage.footerPrivacyPolicy, href: "/privacy" },
                  { label: tr.homePage.footerTerms, href: "/terms/" },
                  { label: tr.homePage.footerRefundPolicy, href: "/refund-policy/" },
                  { label: tr.homePage.footerContact, href: "/contact/" },
                  ...(faqOn ? [{ label: tr.helpAndAlerts.helpFaq, href: "/help/" }] : []),
                ],
              },
            ].map((col) => (
              <div key={col.title}>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-body)", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--afa-amber)", marginBottom: "var(--afa-space-5)" }}>{col.title}</div>
                <ul style={{ listStyle: "none", padding: 0, display: "flex", flexDirection: "column", gap: "var(--afa-space-10px)" }}>
                  {col.links.map((link) => (
                    <li key={link.label}><Link href={link.href} style={{ fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-body)", color: "var(--afa-text-muted)", textDecoration: "none" }}>{link.label}</Link></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "var(--afa-space-32px)", borderTop: "1px solid var(--afa-tint-08)", fontFamily: "var(--font-sans)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-muted)", flexWrap: "wrap", gap: "var(--afa-space-2)" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--afa-space-1)" }}>
              <span>{tr.homePage.footerCopyright}</span>
              <span style={{ fontSize: "var(--afa-text-small)" }}>{tr.homePage.footerProductOf}</span>
            </div>
            <span>{tr.homePage.footerMadeWith}</span>
          </div>
        </div>
      </footer>
    </main>
  );
}