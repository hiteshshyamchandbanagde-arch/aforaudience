// AFA logo: every place that draws the logo mark uses the Audience A
// (chosen by Hitesh, 5 Dec 2026, for the trademark filing) from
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
  LOGO_A_PATH,
  LOGO_A_STROKE_WIDTH,
  LOGO_COLORS,
  LOGO_HEAD_RADIUS,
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

test('the mark is an A plus three separate heads that fit inside it', () => {
  assert.equal(LOGO_HEADS.length, 3)
  const xs = LOGO_HEADS.map((h) => h.cx)
  for (let i = 1; i < xs.length; i++) {
    // heads never touch, so the B&W filing version still shows three
    assert.ok(xs[i] - xs[i - 1] > 2 * LOGO_HEAD_RADIUS, 'heads overlap')
  }
  // the middle head is amber, the side heads cream; colours are fixed
  assert.equal(LOGO_HEADS[1].fill, LOGO_COLORS.headMiddle)
  assert.equal(LOGO_HEADS[0].fill, LOGO_COLORS.headSide)
  assert.equal(LOGO_HEADS[2].fill, LOGO_COLORS.headSide)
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
    assert.match(src, /LOGO_A_PATH/, `${file} does not use LOGO_A_PATH`)
    assert.match(src, /LOGO_HEADS/, `${file} does not use LOGO_HEADS`)
  }
})

test('offline page (template and built file) carries the same geometry', () => {
  for (const file of [SURFACES.offlineTemplate, SURFACES.offlinePage]) {
    const src = read(file)
    assert.ok(src.includes(`d="${LOGO_A_PATH}"`), `${file}: A path differs`)
    assert.ok(src.includes(`stroke="${LOGO_COLORS.a}" stroke-width="${LOGO_A_STROKE_WIDTH}"`), `${file}: A stroke differs`)
    for (const h of LOGO_HEADS) {
      assert.ok(src.includes(`<circle cx="${h.cx}" cy="${h.cy}" r="${LOGO_HEAD_RADIUS}" fill="${h.fill}"/>`), `${file}: head at ${h.cx} differs`)
    }
  }
})

test('PWA icon generator mirrors brand-logo.ts', () => {
  const py = read(SURFACES.pwaIcons)
  const pts = [...LOGO_A_PATH.matchAll(/(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/g)].map((m) => `(${m[1]}, ${m[2]})`)
  assert.ok(py.includes(`A_POINTS = [${pts.join(', ')}]`), 'A_POINTS differ from LOGO_A_PATH')
  assert.ok(py.includes(`A_STROKE = ${LOGO_A_STROKE_WIDTH}`), 'A_STROKE differs')
  assert.ok(py.includes(`HEAD_R = ${LOGO_HEAD_RADIUS}`), 'HEAD_R differs')
  const heads = LOGO_HEADS.map((h) => `(${h.cx}, ${h.cy}, ${h.fill === LOGO_COLORS.headMiddle ? 'HEAD_MIDDLE' : 'HEAD_SIDE'})`)
  assert.ok(py.includes(`HEADS = [${heads.join(', ')}]`), 'HEADS differ')
  for (const [k, v] of [['BG', LOGO_COLORS.tile], ['A_COLOR', LOGO_COLORS.a], ['HEAD_SIDE', LOGO_COLORS.headSide], ['HEAD_MIDDLE', LOGO_COLORS.headMiddle]]) {
    assert.match(py, new RegExp(`^${k} = "${v}"`, 'm'), `${k} differs`)
  }
})

console.log(`\n${passed} passed`)
