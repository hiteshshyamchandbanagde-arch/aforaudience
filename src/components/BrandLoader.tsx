import { LOGO_BEAM_PATH, LOGO_COLORS, LOGO_HEAD_RING_WIDTH, LOGO_HEADS } from '@/lib/brand-logo'

// Branded loading indicator: a 56px copy of the app icon (src/app/icon.svg,
// the "Crowd in the light" mark, locked 5 Dec 2026). Geometry and colours
// come from src/lib/brand-logo.ts so the loader can't drift from the logo.
// The beam stays still; the audience heads pulse in turn, so it reads as
// "the crowd arriving" rather than a generic spinner.
export default function BrandLoader({ label = 'Loading...' }: { label?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--afa-space-4)', padding: 'var(--afa-space-64px) var(--afa-space-32px)' }}>
      <svg width="56" height="56" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" data-testid="brand-loader-mark">
        <rect width="64" height="64" rx="16" fill={LOGO_COLORS.tile} />
        <path d={LOGO_BEAM_PATH} fill={LOGO_COLORS.beam} />
        {LOGO_HEADS.map((h, i) => (
          <circle key={i} cx={h.cx} cy={h.cy} r={h.r} fill={h.fill} stroke={LOGO_COLORS.tile} strokeWidth={LOGO_HEAD_RING_WIDTH}>
            <animate attributeName="opacity" values="1;0.35;1" dur="1.2s" begin={`${i * 0.12}s`} repeatCount="indefinite" />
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
