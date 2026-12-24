"use client"
import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import BrowseSearchDropdown from "@/components/BrowseSearchDropdown"
import Button from "@/components/ui/Button"
import Photo from "@/components/Photo"
import VenueNoPhoto, { capacityTier } from "@/components/VenueNoPhoto"
import { cityLabel } from "@/lib/country-codes"
import { englishCityName, pickCity, sameCity } from "@/lib/city-english"
import { isPlaceholderImageUrl } from "@/lib/placeholder-image"
import { useLocale } from "@/lib/i18n/translate"
import { ArrowUpRightIcon, ChevronDownIcon } from "@/components/icons/VenueIcons"
import SearchInputBox from "@/components/SearchInputBox"
import SpinnerOverlay from "@/components/SpinnerOverlay"
import { LOCATION_CHANGED_EVENT, MOBILE_SEARCH_EVENT, MOBILE_SEARCH_SYNC_EVENT, type LocationChangedDetail } from "@/lib/app-events"

interface VenueItem {
  id: string
  name: string
  city: string
  country: string | null
  capacity: number
  priceRangeLabel: string | null
  photos: string[]
}

// GEN-2608-074 - migrated off Theme Phase 0 tokens (--afa-plum-black/
// --afa-terracotta/--afa-gold, literal white cards) onto the locked
// ink/cream/amber/orange system, per the approved Figma Make export
// ("Venues Directory + Detail", verified against real schema 19 Aug -
// see docs/design.md). Replaces the old circular-monogram fallback
// (monogramTone) with the capacity-tier illustrated panel (VenueNoPhoto)
// since Venue has no genre-equivalent category field. Also fixes
// BUG-2608-074-class mobile clipping - the grid previously had zero
// @media breakpoints.
export default function VenuesGridClient({ venues, defaultCity }: { venues: VenueItem[]; defaultCity?: string | null }) {
  const { t: tr } = useLocale()
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [navigatingId, setNavigatingId] = useState<string | null>(null)
  const [search, setSearchState] = useState("")
  // BUG-2612-034 - the page's own box and the header search share one
  // query, kept in ?q= (so /venues?q=Delhi from the header lands
  // filtered). Typing in either updates the list and the other box.
  const setSearch = (value: string) => {
    setSearchState(value)
    syncQuery(value)
  }
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('q') ?? ""
    if (initial) {
      setSearchState(initial)
      window.dispatchEvent(new CustomEvent(MOBILE_SEARCH_SYNC_EVENT, { detail: { query: initial } }))
    }
    const onHeaderSearch = (e: Event) => {
      const detail = (e as CustomEvent<{ query: string }>).detail
      if (!detail) return
      setSearchState(detail.query)
      replaceQueryParam(detail.query)
    }
    window.addEventListener(MOBILE_SEARCH_EVENT, onHeaderSearch)
    return () => window.removeEventListener(MOBILE_SEARCH_EVENT, onHeaderSearch)
  }, [])
  // BUG-2608-079 - a dead venue.photos[0] URL previously left Photo
  // rendering a broken card image. Cards are rendered inline in this
  // .map() rather than as their own component, so failures are tracked
  // per venue id in one Set here instead of per-card local state.
  const [failedPhotoIds, setFailedPhotoIds] = useState<Set<string>>(new Set())
  const cityOptions = Array.from(new Map(venues.map((v) => [englishCityName(v.city), v.country])).entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([city, country]) => ({ city, label: cityLabel(city, country) }))
  const cities = cityOptions.map((c) => c.city)
  const [selectedCity, setSelectedCity] = useState(
    pickCity(cities, defaultCity) ?? "All Cities"
  )
  const [cityOpen, setCityOpen] = useState(false)
  const cityRef = useRef<HTMLDivElement>(null)

  // BUG-2609-078 - the server picks the starting city from the saved
  // location; a change on the location chip after that arrives here.
  // A city with no venues falls back to All Cities, as on first load.
  useEffect(() => {
    const onLocationChanged = (e: Event) => {
      const city = (e as CustomEvent<LocationChangedDetail>).detail?.city
      if (!city) return
      setSelectedCity(pickCity(cities, city) ?? "All Cities")
      setCityOpen(false)
    }
    window.addEventListener(LOCATION_CHANGED_EVENT, onLocationChanged)
    return () => window.removeEventListener(LOCATION_CHANGED_EVENT, onLocationChanged)
  }, [venues])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (cityRef.current && !cityRef.current.contains(e.target as Node)) setCityOpen(false)
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const goToVenue = (id: string) => {
    if (navigatingId) return
    setNavigatingId(id)
    startTransition(() => {
      router.push(`/venues/${id}`)
    })
  }

  const filtered = venues.filter((v) => {
    const matchSearch =
      v.name.toLowerCase().includes(search.toLowerCase()) || v.city.toLowerCase().includes(search.toLowerCase())
    // 24 Dec - "नई दिल्ली" venues list under "New Delhi": English name on both sides.
    const matchCity = selectedCity === "All Cities" || sameCity(v.city, selectedCity)
    return matchSearch && matchCity
  })

  const tierLabel = (capacity: number) => {
    const tier = capacityTier(capacity)
    return tier === "intimate" ? tr.venuesPage.tierIntimate : tier === "mid" ? tr.venuesPage.tierMidSize : tr.venuesPage.tierLarge
  }

  return (
    <div>
      <style>{`
        .afa-venues-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: var(--afa-space-6); }
        @media (max-width: 700px) {
          .afa-venues-grid { grid-template-columns: 1fr; gap: var(--afa-space-5); }
        }
        /* BUG-2608-072 (gap 4) - export uses group-hover:border-amber/60
           on the card border and group-hover:text-amber on the title,
           plus a fade-in arrow button - none of that was wired up.
           Border set here (not inline) so the :hover rule can actually
           win - an inline style's border would always beat a stylesheet
           :hover rule regardless of specificity tricks. */
        .afa-venue-card { border: 1px solid var(--afa-tint-10); transition: border-color 0.3s ease; }
        .afa-venue-card:hover { border-color: var(--afa-amber-strong); }
        .afa-venue-card-title { color: var(--afa-text-primary); transition: color 0.3s ease; }
        .afa-venue-card:hover .afa-venue-card-title { color: var(--afa-amber); }
        .afa-venue-card-arrow { opacity: 0; }
        .afa-venue-card:hover .afa-venue-card-arrow { opacity: 1; }
        /* City filter (Gap 7, full-fidelity audit) - export's custom
           listbox trigger/option hover states, same inline-style-can't-
           :hover reasoning as the card border above. */
        .afa-city-filter-trigger { border-color: var(--afa-border-resting); }
        .afa-city-filter-trigger:hover { border-color: var(--afa-amber-border); }
      `}</style>

      <div style={{ display: "flex", gap: "var(--afa-space-3)", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 280px" }}>
          <BrowseSearchDropdown
            query={search}
            items={filtered}
            getId={(v) => v.id}
            emptyLabel={tr.common.nounVenues}
            translate
            onSelect={(v) => goToVenue(v.id)}
            renderRow={(v) => (
              <>
                <span style={{ fontWeight: 600 }}>{v.name}</span>
                <span style={{ opacity: 0.5, marginLeft: "var(--afa-space-2)" }}>{v.city}</span>
              </>
            )}
          >
            <SearchInputBox
              value={search}
              onChange={setSearch}
              placeholder={tr.venuesPage.searchPlaceholder}
              style={{ width: "100%" }}
            />
          </BrowseSearchDropdown>
        </div>

        <div ref={cityRef} style={{ position: "relative", width: "256px", flexShrink: 0 }}>
          <Button
            // bare-reason: select-field trigger that must match the SearchInputBox field beside it (border, surface, padding, hover border); a form field, not a button look
            variant="bare"
            type="button"
            onClick={() => setCityOpen((o) => !o)}
            className="afa-city-filter-trigger"
            style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: "var(--afa-space-3)", padding: "var(--afa-space-14px) var(--afa-space-4)", borderWidth: "1px", borderStyle: "solid", background: "var(--afa-surface-page)", color: "var(--afa-text-primary)", fontSize: "var(--afa-text-body-lg)", fontFamily: "var(--font-sans)", textAlign: "left" }}
          >
            <span style={{ opacity: selectedCity === "All Cities" ? 0.65 : 1 }}>
              {selectedCity === "All Cities" ? tr.venuesPage.filterAllCities : cityOptions.find((c) => c.city === selectedCity)?.label ?? selectedCity}
            </span>
            <ChevronDownIcon style={{ width: "16px", height: "16px", color: "var(--afa-text-muted)", flexShrink: 0, transition: "transform 0.2s ease", transform: cityOpen ? "rotate(180deg)" : "none" }} />
          </Button>
          {cityOpen && (
            <ul style={{ position: "absolute", zIndex: 20, top: "calc(100% + 4px)", left: 0, right: 0, margin: 0, padding: "var(--afa-space-1) 0", listStyle: "none", background: "var(--afa-surface-page)", border: "1px solid var(--afa-border-resting)", boxShadow: "0 12px 40px var(--afa-shadow)" }}>
              <li>
                <Button
                  variant="menu-row"
                  type="button"
                  selected={selectedCity === "All Cities"}
                  onClick={() => { setSelectedCity("All Cities"); setCityOpen(false) }}
                >
                  {tr.venuesPage.filterAllCities}
                </Button>
              </li>
              {cityOptions.map((c) => (
                <li key={c.city}>
                  <Button
                    variant="menu-row"
                    type="button"
                    selected={c.city === selectedCity}
                    onClick={() => { setSelectedCity(c.city); setCityOpen(false) }}
                  >
                    {c.label}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Export (VenuesDirectory.tsx line 99-102) shows a live results
          count between the controls and the grid - missing entirely from
          the live build until this audit. */}
      <div style={{ marginTop: "var(--afa-space-6)", marginBottom: "var(--afa-space-6)", fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: "var(--afa-text-primary)", opacity: 0.5 }}>
        {filtered.length} {filtered.length === 1 ? tr.venuesPage.resultsCountSingular : tr.venuesPage.resultsCountPlural}
        {selectedCity !== "All Cities" && tr.venuesPage.resultsCountInCity.replace("{city}", cityOptions.find((c) => c.city === selectedCity)?.label ?? selectedCity)}
      </div>

      <div className="afa-venues-grid">
      {filtered.map((v) => {
        const isNavigatingThis = navigatingId === v.id
        const photo = failedPhotoIds.has(v.id) ? null : v.photos?.find((p) => !isPlaceholderImageUrl(p)) || null
        return (
          <div
            key={v.id}
            role="link"
            tabIndex={0}
            aria-busy={isNavigatingThis}
            onClick={() => goToVenue(v.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                goToVenue(v.id)
              }
            }}
            className="hover-lift-card afa-focusable afa-venue-card"
            style={{
              position: "relative",
              display: "block",
              background: "var(--afa-surface-raised)",
              overflow: "hidden",
              borderRadius: "var(--afa-radius-xs)",
              cursor: navigatingId ? "default" : "pointer",
              opacity: navigatingId && !isNavigatingThis ? 0.5 : 1,
              transition: "opacity 0.15s ease",
            }}
          >
            <SpinnerOverlay isNavigating={isNavigatingThis} size={24} accentColor="var(--afa-fill-solid)" scrimBackground="var(--afa-scrim)" />

            <div style={{ position: "relative", width: "100%", aspectRatio: "4 / 3", overflow: "hidden" }}>
              {photo ? (
                <Photo src={photo} alt={v.name} onError={() => setFailedPhotoIds((prev) => new Set(prev).add(v.id))} />
              ) : (
                <VenueNoPhoto capacity={v.capacity} seed={v.id} />
              )}
              {/* BUG-2608-072 gap 4 baked this badge into VenueNoPhoto,
                  so it only ever showed on no-photo fallback cards -
                  export (VenueCard.tsx) overlays it on the media wrapper
                  regardless of whether a real photo or the fallback is
                  showing underneath. */}
              <span style={{ position: "absolute", top: "10px", left: "10px", fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-caption)", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: "var(--afa-text-primary)", opacity: 0.6 }}>
                {tierLabel(v.capacity)}
              </span>
              <span
                className="afa-venue-card-arrow"
                style={{
                  position: "absolute",
                  top: "12px",
                  right: "12px",
                  width: "32px",
                  height: "32px",
                  borderRadius: "50%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px solid var(--afa-tint-20)",
                  background: "var(--afa-scrim)",
                  backdropFilter: "blur(4px)",
                  color: "var(--afa-text-primary)",
                  transition: "opacity 0.3s ease",
                }}
              >
                <ArrowUpRightIcon style={{ width: "16px", height: "16px" }} />
              </span>
            </div>

            <div style={{ padding: "var(--afa-space-14px) var(--afa-space-18px) var(--afa-space-5)" }}>
              <h2 className="afa-venue-card-title" style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-display)", lineHeight: 1.05, letterSpacing: "-0.01em", marginBottom: "var(--afa-space-6px)" }}>
                {v.name}
              </h2>
              <div style={{ display: "flex", alignItems: "baseline", gap: "var(--afa-space-2)", fontSize: "var(--afa-text-ui)", color: "var(--afa-text-secondary)" }}>
                <span>{cityLabel(v.city, v.country)}</span>
                <span style={{ opacity: 0.5 }}>·</span>
                <span>{v.capacity.toLocaleString("en-IN")} {tr.venuesPage.seatsLabel}</span>
              </div>
              {v.priceRangeLabel && (
                <div style={{ fontFamily: "var(--font-mono)", fontSize: "var(--afa-text-micro)", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--afa-text-primary)", opacity: 0.55, marginTop: "var(--afa-space-10px)" }}>{v.priceRangeLabel}</div>
              )}
            </div>
          </div>
        )
      })}
      </div>
    </div>
  )
}

function replaceQueryParam(value: string) {
  const url = new URL(window.location.href)
  if (value.trim()) url.searchParams.set("q", value)
  else url.searchParams.delete("q")
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash)
}

function syncQuery(value: string) {
  replaceQueryParam(value)
  window.dispatchEvent(new CustomEvent(MOBILE_SEARCH_SYNC_EVENT, { detail: { query: value } }))
}
