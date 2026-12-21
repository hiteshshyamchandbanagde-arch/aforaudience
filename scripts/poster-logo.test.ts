// BUG-2612-051 - share posters and the ticket PDF show the CURRENT logo
// (the arch-A mark the app header shows since the new-logo default,
// NEW_LOGO_ASSETS.mark512), never the old Spotlight & Crowd geometry;
// and posters load a Devanagari font so Marathi/Hindi text renders.
//
//   npx tsx scripts/poster-logo.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { NEW_LOGO_ASSETS } from '../src/lib/new-logo-preview'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (f: string) => readFileSync(f, 'utf8')

const POSTER_LOGO = 'src/app/api/posters/poster-logo.tsx'
const ROUTES = ['src/app/api/posters/artist/[performanceId]/route.tsx', 'src/app/api/posters/organiser/[eventId]/route.tsx']

test('the header mark file exists (public/brand/v2/mark-512.png)', () => {
  assert.equal(NEW_LOGO_ASSETS.mark512, '/brand/v2/mark-512.png')
  assert.ok(existsSync(`public${NEW_LOGO_ASSETS.mark512}`))
})

test('poster logo draws the current mark, not the old geometry', () => {
  const src = read(POSTER_LOGO)
  assert.match(src, /NEW_LOGO_ASSETS\.mark512/)
  for (const old of ['LOGO_BEAM_PATH', 'LOGO_HEADS', '@/lib/brand-logo']) assert.ok(!src.includes(old), `${POSTER_LOGO} still uses ${old}`)
})

test('both poster routes load the mark and pass it to every logo', () => {
  for (const f of ROUTES) {
    const src = read(f)
    assert.match(src, /const logoSrc = await loadPosterLogoSrc\(\)/, f)
    assert.doesNotMatch(src, /<PosterLogo(Tile|Watermark) \/>/, `${f}: a logo without src`)
  }
})

test('ticket PDF draws the current mark', () => {
  const src = read('src/lib/ticket-pdf.ts')
  assert.match(src, /NEW_LOGO_ASSETS\.mark512/)
  assert.match(src, /page\.drawImage\(mark,/)
})

test('posters load a Devanagari font next to Playfair', () => {
  const src = read('src/lib/poster-fonts.ts')
  assert.match(src, /NotoSansDevanagari-Regular\.ttf/)
  assert.match(src, /NotoSansDevanagari-Bold\.ttf/)
  assert.ok(existsSync('src/server-fonts/NotoSansDevanagari-Regular.ttf'))
})

test('the logo and fonts are traced into the API functions', () => {
  const cfg = read('next.config.ts')
  assert.match(cfg, /\.\/src\/server-fonts\/\*\*\/\*\.ttf/)
  assert.match(cfg, /\.\/public\/brand\/v2\/mark-512\.png/)
})

console.log(`\n${passed} passed`)
