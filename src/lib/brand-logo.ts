// AFA logo mark: "Crowd in the light" (Option 1, locked by Hitesh on
// 5 Dec 2026 for the trademark filing). A spotlight beam shaped like a
// capital A, with the audience lit at its foot: three heads inside the
// beam, three larger heads in front (cream, amber, cream). Replaces the
// old three horizontal bars, which read like a generic menu icon.
//
// Single source of the mark's geometry and colours. Every place that
// draws the logo (src/app/icon.svg, BrandLoader, the intro splash in
// layout.tsx, the offline page, the PWA icons, the share posters) uses
// these values; scripts/brand-logo.test.ts fails if one drifts or the
// old bars come back. Figma: "AFA Logo — Trademark options", frame
// "FINAL — AFA logo (Option 1, Crowd in the light)".
//
// Each head has a ring in the colour behind the mark (LOGO_COLORS.tile on
// the dark tile) so heads stay separate from the beam and from each
// other, also in the black & white version used for the filing.
//
// The logo colours are fixed by design: they never follow token or
// theme edits (docs/design.md, brand elements theme-invariance).

export const LOGO_COLORS = {
  tile: '#0E0C0A', // token-ok(hex-color-literal): logo, fixed by design
  beam: '#C8441A', // token-ok(hex-color-literal): logo, fixed by design
  head: '#F7F3EE', // token-ok(hex-color-literal): logo, fixed by design
  headAccent: '#C9973A', // token-ok(hex-color-literal): logo, fixed by design
} as const

// 64x64 viewBox, same box as the old icon.svg.
export const LOGO_BEAM_PATH = 'M32 8 L51 45 L13 45 Z'
export const LOGO_HEAD_RING_WIDTH = 1.6
export const LOGO_HEADS = [
  // inside the beam
  { cx: 24.5, cy: 39.5, r: 3.2, fill: LOGO_COLORS.head },
  { cx: 32, cy: 39.5, r: 3.2, fill: LOGO_COLORS.head },
  { cx: 39.5, cy: 39.5, r: 3.2, fill: LOGO_COLORS.head },
  // front row
  { cx: 19.5, cy: 50, r: 4.2, fill: LOGO_COLORS.head },
  { cx: 32, cy: 50, r: 4.2, fill: LOGO_COLORS.headAccent },
  { cx: 44.5, cy: 50, r: 4.2, fill: LOGO_COLORS.head },
] as const

/** The mark as SVG markup (no tile). `ring` = the colour behind the mark. */
export function logoMarkSvgInner(ring: string = LOGO_COLORS.tile): string {
  const beam = `<path d="${LOGO_BEAM_PATH}" fill="${LOGO_COLORS.beam}"/>`
  const heads = LOGO_HEADS.map(
    (h) => `<circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="${h.fill}" stroke="${ring}" stroke-width="${LOGO_HEAD_RING_WIDTH}"/>`,
  ).join('')
  return beam + heads
}

/** The app icon: the mark on the dark rounded tile (= src/app/icon.svg). */
export function logoIconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${LOGO_COLORS.tile}"/>${logoMarkSvgInner()}</svg>`
}
