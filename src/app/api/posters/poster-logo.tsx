import { LOGO_BEAM_PATH, LOGO_COLORS, LOGO_HEADS, LOGO_TILE_RADIUS, LOGO_VIEWBOX } from '@/lib/brand-logo'
// Lives under src/app/api/posters/ with the routes it serves: Satori can't
// read CSS custom properties, so pixel sizes here are exempt from the
// design-token rules like the rest of this folder (check-design-tokens.js).

// The AFA logo mark (Gemini's Spotlight & Crowd) for the share posters
// (next/og / Satori), drawn from src/lib/brand-logo.ts so both poster
// routes match the app icon.

const VB = `0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`

/** 48px tile with the mark, shown before the "AforAudience" wordmark. */
export function PosterLogoTile() {
  return (
    <div style={{ display: 'flex', width: '48px', height: '48px', marginRight: '16px' }}>
      <svg width="48" height="48" viewBox={VB}>
        <rect width={LOGO_VIEWBOX} height={LOGO_VIEWBOX} rx={LOGO_TILE_RADIUS} fill={LOGO_COLORS.tile} />
        <path d={LOGO_BEAM_PATH} fill={LOGO_COLORS.beam} />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={h.r} fill={h.fill} />
        ))}
      </svg>
    </div>
  )
}

/**
 * Faint oversized mark in the background (organiser poster), so the
 * coming-soon state never reads as empty. Transparency is set on each
 * shape (fillOpacity), not on a wrapping element.
 */
export function PosterLogoWatermark({ opacity = 0.06 }: { opacity?: number }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', right: '-60px', bottom: '120px' }}>
      <svg width="520" height="520" viewBox={VB}>
        <path d={LOGO_BEAM_PATH} fill={LOGO_COLORS.beam} fillOpacity={opacity} />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={h.r} fill={h.fill} fillOpacity={opacity} />
        ))}
      </svg>
    </div>
  )
}
