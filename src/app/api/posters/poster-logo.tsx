import { LOGO_A_PATH, LOGO_A_STROKE_WIDTH, LOGO_COLORS, LOGO_HEAD_RADIUS, LOGO_HEADS } from '@/lib/brand-logo'
// Lives under src/app/api/posters/ with the routes it serves: Satori can't
// read CSS custom properties, so pixel sizes here are exempt from the
// design-token rules like the rest of this folder (check-design-tokens.js).

// The AFA logo mark for the share posters (next/og / Satori), drawn from
// src/lib/brand-logo.ts so both poster routes match the app icon.

/** 48px tile with the mark, shown before the "AforAudience" wordmark. */
export function PosterLogoTile() {
  return (
    <div style={{ display: 'flex', width: '48px', height: '48px', marginRight: '16px' }}>
      <svg width="48" height="48" viewBox="0 0 64 64">
        <rect width="64" height="64" rx="12" fill={LOGO_COLORS.tile} />
        <path d={LOGO_A_PATH} fill="none" stroke={LOGO_COLORS.a} strokeWidth={LOGO_A_STROKE_WIDTH} strokeLinejoin="miter" />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={LOGO_HEAD_RADIUS} fill={h.fill} />
        ))}
      </svg>
    </div>
  )
}

/**
 * Faint oversized mark in the background (organiser poster), so the
 * coming-soon state never reads as empty. Transparency is set on each
 * shape (strokeOpacity / fillOpacity), not on a wrapping element.
 */
export function PosterLogoWatermark({ opacity = 0.06 }: { opacity?: number }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', right: '-60px', bottom: '120px' }}>
      <svg width="520" height="520" viewBox="0 0 64 64">
        <path d={LOGO_A_PATH} fill="none" stroke={LOGO_COLORS.a} strokeOpacity={opacity} strokeWidth={LOGO_A_STROKE_WIDTH} strokeLinejoin="miter" />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={LOGO_HEAD_RADIUS} fill={h.fill} fillOpacity={opacity} />
        ))}
      </svg>
    </div>
  )
}
