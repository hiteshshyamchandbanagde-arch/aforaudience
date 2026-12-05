// AFA logo: every place that draws the logo mark uses "Crowd in the light"
// (Option 1, locked by Hitesh on 5 Dec 2026 for the trademark filing) from
// src/lib/brand-logo.ts, and none still draws the old three bars. Run with tsx:
//
//   npx tsx scripts/brand-logo.test.ts
//
// The old mark (three shrinking horizontal bars) read like a generic
// menu / align-left icon, which is weak for a trademark. This test fails
// on origin/qa (old bars everywhere) and passes once all surfaces moved.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import {
  LOGO_BEAM_PATH,
  LOGO_COLORS,
  LOGO_HEAD_RING_WIDTH,
  LOGO_HEADS,
  logoIconSvg,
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
  appIcon: 'src/app/icon.svg',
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

test('the mark is an A-shaped beam plus six separate heads', () => {
  assert.equal(LOGO_HEADS.length, 6)
  // the visible discs (radius minus half the ring) stay at least one ring
  // width apart, so the B&W filing version still shows six separate heads
  const w = LOGO_HEAD_RING_WIDTH
  for (let i = 0; i < LOGO_HEADS.length; i++)
    for (let j = i + 1; j < LOGO_HEADS.length; j++) {
      const a = LOGO_HEADS[i], b = LOGO_HEADS[j]
      const d = Math.hypot(a.cx - b.cx, a.cy - b.cy)
      assert.ok(d >= a.r - w / 2 + (b.r - w / 2) + w, `heads ${i} and ${j} touch`)
    }
  // exactly one accent (amber) head, in the front row; colours are fixed
  assert.deepEqual(LOGO_HEADS.filter((h) => h.fill === LOGO_COLORS.headAccent).length, 1)
  assert.equal(LOGO_HEADS[4].fill, LOGO_COLORS.headAccent)
  assert.match(LOGO_BEAM_PATH, /^M32 \d+ L\d+ \d+ L\d+ \d+ Z$/, 'beam is a triangle with its apex on the centre line')
})

test('src/app/icon.svg is exactly the generated icon', () => {
  const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/> </g, '><').trim()
  assert.equal(norm(read(SURFACES.appIcon)), norm(logoIconSvg()))
})

for (const [name, file] of Object.entries(SURFACES)) {
  test(`${name} (${file}) has no trace of the old three bars`, () => {
    const src = read(file)
    for (const re of OLD_BARS) assert.ok(!re.test(src), `${file} still matches ${re}`)
  })
}

test('loader, splash and poster logo draw from brand-logo.ts', () => {
  for (const file of [SURFACES.loader, SURFACES.splash, SURFACES.posterLogo]) {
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
      const circle = `<circle cx="${h.cx}" cy="${h.cy}" r="${h.r}" fill="${h.fill}" stroke="${LOGO_COLORS.tile}" stroke-width="${LOGO_HEAD_RING_WIDTH}"/>`
      assert.ok(src.includes(circle), `${file}: head at ${h.cx},${h.cy} differs`)
    }
  }
})

test('PWA icon generator mirrors brand-logo.ts', () => {
  const py = read(SURFACES.pwaIcons)
  const pts = [...LOGO_BEAM_PATH.matchAll(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g)].map((m) => `(${m[1]}, ${m[2]})`)
  assert.ok(py.includes(`BEAM_POINTS = [${pts.join(', ')}]`), 'BEAM_POINTS differ from LOGO_BEAM_PATH')
  assert.ok(py.includes(`HEAD_RING = ${LOGO_HEAD_RING_WIDTH}`), 'HEAD_RING differs')
  const heads = LOGO_HEADS.map((h) => `(${h.cx}, ${h.cy}, ${h.r}, ${h.fill === LOGO_COLORS.headAccent ? 'HEAD_ACCENT' : 'HEAD'})`)
  assert.ok(py.includes(`HEADS = [${heads.join(', ')}]`), 'HEADS differ')
  for (const [k, v] of [['BG', LOGO_COLORS.tile], ['BEAM', LOGO_COLORS.beam], ['HEAD', LOGO_COLORS.head], ['HEAD_ACCENT', LOGO_COLORS.headAccent]]) {
    assert.match(py, new RegExp(`^${k} = "${v}"`, 'm'), `${k} differs`)
  }
})

console.log(`\n${passed} passed`)
