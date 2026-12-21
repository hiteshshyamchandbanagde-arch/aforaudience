import { LOGO_BEAM_PATH, LOGO_COLORS, LOGO_HEADS, LOGO_TILE_RADIUS, LOGO_VIEWBOX } from '@/lib/brand-logo'
import NewLogoLoader from '@/components/brand/NewLogoLoader'
import { DEFAULT_LOADER_LABEL } from '@/lib/loader-text'

// Branded loading indicator: a 56px copy of the app icon (Gemini's
// "Spotlight & Crowd" mark on the dark tile, locked 5 Dec 2026). Geometry
// and colours come from src/lib/brand-logo.ts so the loader can't drift
// from the logo. The cone stays still; the crowd's heads pulse in turn,
// so it reads as "the audience arriving" rather than a generic spinner.
//
// New logo ON (default since 13 Dec; OFF with ?newlogo=0): NewLogoLoader swaps in the v2 Loader
// instead; OFF it renders exactly the loader below.
// BUG-2612-039 - the label goes to the v2 loader as given (no label = the home line).
export default function BrandLoader({ label: given }: { label?: string }) {
  const label = given ?? DEFAULT_LOADER_LABEL
  return (
    <NewLogoLoader label={given}>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--afa-space-4)', padding: 'var(--afa-space-64px) var(--afa-space-32px)' }}>
      <svg width="56" height="56" viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`} fill="none" xmlns="http://www.w3.org/2000/svg" data-testid="brand-loader-mark">
        <rect width={LOGO_VIEWBOX} height={LOGO_VIEWBOX} rx={LOGO_TILE_RADIUS} fill={LOGO_COLORS.tile} />
        <path d={LOGO_BEAM_PATH} fill={LOGO_COLORS.beam} />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={h.r} fill={h.fill}>
            <animate attributeName="opacity" values="1;0.35;1" dur="1.2s" begin={`${(i * 0.08).toFixed(2)}s`} repeatCount="indefinite" />
          </circle>
        ))}
      </svg>
      {label && (
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
          {label}
        </span>
      )}
    </div>
    </NewLogoLoader>
  )
}
