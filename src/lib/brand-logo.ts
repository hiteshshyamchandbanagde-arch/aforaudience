// AFA logo mark: "The Spotlight & Crowd" (Option 1, designed with Gemini,
// locked by Hitesh on 5 Dec 2026 for the trademark filing). A spotlight
// cone shaped like a capital A with a curved base, three cream heads lit
// inside it, and the crowd below: two rows of five heads (amber in the
// middle, cream at the edges).
//
// Geometry and colours are copied exactly from Gemini's master SVGs
// (512 viewBox: symbol-color-master, symbol-bw-master; 32 viewBox: the
// small icon). Do not redraw them here: change them in the source design
// first. Figma: "AFA Logo — Trademark options".
//
// Two marks:
//   - the full mark (LOGO_*): app icons 48 px and up, loader, splash,
//     offline page, share posters;
//   - the small mark (LOGO_SMALL): favicon / browser tab (16-32 px), where
//     13 heads would blur. (src/app/icon.svg was removed 13 Dec 2026.)
//
// Every place that draws the logo uses these values;
// scripts/brand-logo.test.ts fails if one drifts or the old bars come back.
// The logo colours are fixed by design: they never follow token or theme
// edits (docs/design.md, brand elements theme-invariance).

export const LOGO_COLORS = {
  tile: '#0E0C0A', // token-ok(hex-color-literal): logo, fixed by design
  beam: '#C8441A', // token-ok(hex-color-literal): logo, fixed by design
  cream: '#F7F3EE', // token-ok(hex-color-literal): logo, fixed by design
  amber: '#C9973A', // token-ok(hex-color-literal): logo, fixed by design
} as const

// ── Full mark, 512 x 512 ────────────────────────────────────────────────
export const LOGO_VIEWBOX = 512
export const LOGO_TILE_RADIUS = 112 // rounded app-icon tile, same ratio as the small icon (7/32)
export const LOGO_BEAM_PATH = 'M256 64 L104 376 Q256 322 408 376 Z'
// In Gemini's order. `touchesBeam`: heads that overlap the beam's base,
// which get a gap ring in one-colour versions (black & white, cream).
export const LOGO_HEADS = [
  { cx: 256, cy: 276, r: 22, fill: LOGO_COLORS.cream, inBeam: true, touchesBeam: false },
  { cx: 192, cy: 304, r: 20, fill: LOGO_COLORS.cream, inBeam: true, touchesBeam: false },
  { cx: 320, cy: 304, r: 20, fill: LOGO_COLORS.cream, inBeam: true, touchesBeam: false },
  { cx: 256, cy: 356, r: 28, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: true },
  { cx: 176, cy: 376, r: 23, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: true },
  { cx: 336, cy: 376, r: 23, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: true },
  { cx: 114, cy: 364, r: 19, fill: LOGO_COLORS.cream, inBeam: false, touchesBeam: true },
  { cx: 398, cy: 364, r: 19, fill: LOGO_COLORS.cream, inBeam: false, touchesBeam: true },
  { cx: 256, cy: 434, r: 32, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: false },
  { cx: 174, cy: 430, r: 24, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: false },
  { cx: 338, cy: 430, r: 24, fill: LOGO_COLORS.amber, inBeam: false, touchesBeam: false },
  { cx: 102, cy: 422, r: 21, fill: LOGO_COLORS.cream, inBeam: false, touchesBeam: false },
  { cx: 410, cy: 422, r: 21, fill: LOGO_COLORS.cream, inBeam: false, touchesBeam: false },
] as const
export const LOGO_GAP_RING_WIDTH = 6 // one-colour versions only

// ── Small mark (favicon), 32 x 32, includes its own tile ────────────────
export const LOGO_SMALL = {
  viewBox: 32,
  tileRadius: 7,
  beamPath: 'M16 3.5 L5.5 21.5 Q16 18.2 26.5 21.5 Z',
  heads: [
    { cx: 16, cy: 14.5, r: 2.3, fill: LOGO_COLORS.cream },
    { cx: 8.5, cy: 24.5, r: 2.6, fill: LOGO_COLORS.cream },
    { cx: 16, cy: 24.8, r: 3.2, fill: LOGO_COLORS.amber },
    { cx: 23.5, cy: 24.5, r: 2.6, fill: LOGO_COLORS.cream },
  ],
} as const

/** The full mark in colour (Gemini's symbol-color-master), no tile, 512 box. */
export function logoMarkSvgInner(): string {
  const beam = `<path d="${LOGO_BEAM_PATH}" fill="${LOGO_COLORS.beam}"/>`
  const heads = LOGO_HEADS.map((h) => `<circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="${h.fill}"/>`).join('')
  return beam + heads
}

/** The full mark on the dark rounded tile (PWA / store icons), 512 box. */
export function logoIconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}"><rect width="${LOGO_VIEWBOX}" height="${LOGO_VIEWBOX}" rx="${LOGO_TILE_RADIUS}" fill="${LOGO_COLORS.tile}"/>${logoMarkSvgInner()}</svg>`
}

/** The old small mark with its tile (was src/app/icon.svg until 13 Dec 2026; legacy). */
export function logoSmallIconSvg(): string {
  const s = LOGO_SMALL
  const heads = s.heads.map((h) => `<circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="${h.fill}"/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.viewBox} ${s.viewBox}"><rect width="${s.viewBox}" height="${s.viewBox}" rx="${s.tileRadius}" fill="${LOGO_COLORS.tile}"/><path d="${s.beamPath}" fill="${LOGO_COLORS.beam}"/>${heads}</svg>`
}
