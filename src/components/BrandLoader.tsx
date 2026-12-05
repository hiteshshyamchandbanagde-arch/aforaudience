import { LOGO_A_PATH, LOGO_A_STROKE_WIDTH, LOGO_COLORS, LOGO_HEAD_RADIUS, LOGO_HEADS } from '@/lib/brand-logo'

// Branded loading indicator: a 56px copy of the app icon (src/app/icon.svg,
// the Audience A mark, chosen 5 Dec 2026). Geometry and colours come from
// src/lib/brand-logo.ts so the loader can't drift from the logo. The A
// stays still; the three audience heads pulse in turn, left to right, so
// it reads as "the audience arriving" rather than a generic spinner.
export default function BrandLoader({ label = 'Loading...' }: { label?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--afa-space-4)', padding: 'var(--afa-space-64px) var(--afa-space-32px)' }}>
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" data-testid="brand-loader-mark">
        <rect width="64" height="64" rx="16" fill={LOGO_COLORS.tile} />
        <path d={LOGO_A_PATH} fill="none" stroke={LOGO_COLORS.a} strokeWidth={LOGO_A_STROKE_WIDTH} strokeLinejoin="miter" />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={LOGO_HEAD_RADIUS} fill={h.fill}>
            <animate attributeName="opacity" values="1;0.35;1" dur="1.2s" begin={`${i * 0.2}s`} repeatCount="indefinite" />
          </circle>
        ))}
      </svg>
      {label && (
        <span style={{ fontFamily: 'var(--font-sans)', fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)', opacity: 0.5 }}>
          {label}
        </span>
      )}
    </div>
  )
}
