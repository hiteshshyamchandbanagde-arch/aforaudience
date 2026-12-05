// AFA logo mark: "Audience A" (chosen by Hitesh, 5 Dec 2026, for the
// trademark filing). An orange A whose crossbar is the audience: three
// heads (cream, amber, cream). Replaces the old three horizontal bars,
// which read like a generic menu icon.
//
// Single source of the mark's geometry and colours. Every place that
// draws the logo (src/app/icon.svg, BrandLoader, the intro splash in
// layout.tsx, the offline page, the PWA icons, the share posters) uses
// these values; scripts/brand-logo.test.ts fails if one drifts or the
// old bars come back. Figma: "AFA Logo — Trademark options", frame
// "FINAL — AFA logo (Audience A)".
//
// The logo colours are fixed by design: they never follow token or
// theme edits (docs/design.md, brand elements theme-invariance).

export const LOGO_COLORS = {
  tile: '#0E0C0A', // token-ok(hex-color-literal): logo, fixed by design
  a: '#C8441A', // token-ok(hex-color-literal): logo, fixed by design
  headSide: '#F7F3EE', // token-ok(hex-color-literal): logo, fixed by design
  headMiddle: '#C9973A', // token-ok(hex-color-literal): logo, fixed by design
} as const

// 64x64 viewBox, same box as the old icon.svg.
export const LOGO_A_PATH = 'M13 53 L32 13 L51 53'
export const LOGO_A_STROKE_WIDTH = 6
export const LOGO_HEAD_RADIUS = 3.4
export const LOGO_HEADS = [
  { cx: 24, cy: 47.5, fill: LOGO_COLORS.headSide },
  { cx: 32, cy: 44.5, fill: LOGO_COLORS.headMiddle },
  { cx: 40, cy: 47.5, fill: LOGO_COLORS.headSide },
] as const

/** The mark as SVG markup (no tile), for places that need a string. */
export function logoMarkSvgInner(): string {
  const a = `<path d="${LOGO_A_PATH}" fill="none" stroke="${LOGO_COLORS.a}" stroke-width="${LOGO_A_STROKE_WIDTH}" stroke-linejoin="miter"/>`
  const heads = LOGO_HEADS.map((h) => `<circle cx="${h.cx}" cy="${h.cy}" r="${LOGO_HEAD_RADIUS}" fill="${h.fill}"/>`).join('')
  return a + heads
}

/** The app icon: the mark on the dark rounded tile (= src/app/icon.svg). */
export function logoIconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${LOGO_COLORS.tile}"/>${logoMarkSvgInner()}</svg>`
}
