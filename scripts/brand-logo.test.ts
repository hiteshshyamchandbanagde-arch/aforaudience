// AFA logo: every place that draws the logo mark uses Gemini's "Spotlight &
// Crowd" (Option 1, locked by Hitesh on 5 Dec 2026 for the trademark
// filing) from src/lib/brand-logo.ts, and none still draws the old three
// bars. Run with tsx:
//
//   npx tsx scripts/brand-logo.test.ts
//
// The old mark (three shrinking horizontal bars) read like a generic
// menu / align-left icon, which is weak for a trademark. This test fails
// on origin/qa (old bars everywhere) and passes once all surfaces moved.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  LOGO_BEAM_PATH,
  LOGO_COLORS,
  LOGO_HEADS,
  LOGO_SMALL,
  LOGO_VIEWBOX,
} from '../src/lib/brand-logo'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const ROOT = path.join(__dirname, '..')
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8')

// Every surface that draws the mark.
const SURFACES = {
  loader: 'src/components/BrandLoader.tsx',
  splash: 'src/app/layout.tsx',
  offlineTemplate: 'scripts/offline-page/offline.template.html',
  offlinePage: 'public/offline.html',
  posterLogo: 'src/app/api/posters/poster-logo.tsx',
  pwaIcons: 'scripts/gen-pwa-icons.py',
} as const

// Fingerprints of the old three-bar mark, in each way it was written.
const OLD_BARS = [
  /M18 18h28v8H18z/,
  /M18 30h20v8H18z/,
  /M18 42h14v8H18z/,
  /<rect x="18" y="(18|30|42)" width="(28|20|14)" height="8"/,
  /barTop|barMiddle|barBottom/,
  /BAR1|BAR2|BAR3/,
]

// Gemini's master (symbol-color-master.svg), as Hitesh received it. The
// app must carry it unchanged: a redraw here would no longer be the mark
// that goes to the trademark registry.
const GEMINI_BEAM = 'M256 64 L104 376 Q256 322 408 376 Z'
const GEMINI_HEADS: [number, number, number, string][] = [
  [256, 276, 22, '#F7F3EE'], [192, 304, 20, '#F7F3EE'], [320, 304, 20, '#F7F3EE'],
  [256, 356, 28, '#C9973A'], [176, 376, 23, '#C9973A'], [336, 376, 23, '#C9973A'],
  [114, 364, 19, '#F7F3EE'], [398, 364, 19, '#F7F3EE'],
  [256, 434, 32, '#C9973A'], [174, 430, 24, '#C9973A'], [338, 430, 24, '#C9973A'],
  [102, 422, 21, '#F7F3EE'], [410, 422, 21, '#F7F3EE'],
]

test("brand-logo.ts carries Gemini's master unchanged", () => {
  assert.equal(LOGO_VIEWBOX, 512)
  assert.equal(LOGO_BEAM_PATH, GEMINI_BEAM)
  assert.equal(LOGO_COLORS.beam, '#C8441A')
  assert.deepEqual(LOGO_HEADS.map((h) => [h.cx, h.cy, h.r, h.fill]), GEMINI_HEADS)
})

test("small favicon mark is Gemini's 32 px icon", () => {
  assert.equal(LOGO_SMALL.beamPath, 'M16 3.5 L5.5 21.5 Q16 18.2 26.5 21.5 Z')
  assert.equal(LOGO_SMALL.heads.length, 4)
})

// 13 Dec 2026: the arch-A new logo is the default; the browser-tab icon is
// src/app/favicon.ico (newmark art, checked in scripts/newlogo-icons.test.ts).
// The old-mark src/app/icon.svg was removed so it can't win over it.
test('src/app/icon.svg (old small mark) is gone; favicon.ico is the tab icon', () => {
  assert.ok(!existsSync(path.join(ROOT, 'src/app/icon.svg')), 'src/app/icon.svg must not come back')
  assert.ok(existsSync(path.join(ROOT, 'src/app/favicon.ico')), 'src/app/favicon.ico present')
})

for (const [name, file] of Object.entries(SURFACES)) {
  test(`${name} (${file}) has no trace of the old three bars`, () => {
    const src = read(file)
    for (const re of OLD_BARS) assert.ok(!re.test(src), `${file} still matches ${re}`)
  })
}

// BUG-2612-051 (21 Dec): the share posters moved to the current arch-A
// mark (scripts/poster-logo.test.ts), so the poster logo no longer draws
// from brand-logo.ts; loader and splash still do.
test('loader and splash draw from brand-logo.ts', () => {
  for (const file of [SURFACES.loader, SURFACES.splash]) {
    const src = read(file)
    assert.match(src, /from ['"]@\/lib\/brand-logo['"]/, `${file} does not import brand-logo`)
    assert.match(src, /LOGO_BEAM_PATH/, `${file} does not use LOGO_BEAM_PATH`)
    assert.match(src, /LOGO_HEADS/, `${file} does not use LOGO_HEADS`)
  }
})

test('offline page (template and built file) carries the same geometry', () => {
  for (const file of [SURFACES.offlineTemplate, SURFACES.offlinePage]) {
    const src = read(file)
    assert.ok(src.includes(`<path d="${LOGO_BEAM_PATH}" fill="${LOGO_COLORS.beam}"/>`), `${file}: beam differs`)
    for (const h of LOGO_HEADS) {
      assert.ok(src.includes(`<circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="${h.fill}"/>`), `${file}: head at ${h.cx},${h.cy} differs`)
    }
  }
})

test('PWA icon generator mirrors brand-logo.ts', () => {
  const py = read(SURFACES.pwaIcons)
  const [ax, ay, lx, ly, cx, cy, rx, ry] = LOGO_BEAM_PATH.match(/\d+(?:\.\d+)?/g)!.map(Number)
  assert.ok(
    py.includes(`BEAM_APEX, BEAM_LEFT, BEAM_CTRL, BEAM_RIGHT = (${ax}, ${ay}), (${lx}, ${ly}), (${cx}, ${cy}), (${rx}, ${ry})`),
    'beam points differ from LOGO_BEAM_PATH',
  )
  const name = (fill: string) => (fill === LOGO_COLORS.amber ? 'AMBER' : 'CREAM')
  const heads = LOGO_HEADS.map((h) => `(${h.cx}, ${h.cy}, ${h.r}, ${name(h.fill)})`)
  assert.ok(py.includes(`HEADS = [${heads.join(', ')}]`), 'HEADS differ')
  const small = LOGO_SMALL.heads.map((h) => `(${h.cx}, ${h.cy}, ${h.r}, ${name(h.fill)})`)
  assert.ok(py.includes(`SMALL_HEADS = [${small.join(', ')}]`), 'SMALL_HEADS differ')
  for (const [k, v] of [['TILE', LOGO_COLORS.tile], ['BEAM', LOGO_COLORS.beam], ['CREAM', LOGO_COLORS.cream], ['AMBER', LOGO_COLORS.amber]]) {
    assert.match(py, new RegExp(`^${k} = "${v}"`, 'm'), `${k} differs`)
  }
})

console.log(`\n${passed} passed`)
