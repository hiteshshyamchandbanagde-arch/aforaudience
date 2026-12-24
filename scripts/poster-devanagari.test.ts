// B6 item 4 - Devanagari on the share posters is shaped (matra order,
// conjuncts), not drawn in code-point order. Run with:
//
//   npx tsx scripts/poster-devanagari.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import 'regenerator-runtime/runtime'
import fontkit from '@pdf-lib/fontkit'
import { hasDevanagari, loadPosterText, shapeWordWithPosterFont } from '../src/lib/poster-shaped-text'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const font = (fontkit as unknown as { create(b: Uint8Array): { glyphForCodePoint(c: number): { id: number } } }).create(
  new Uint8Array(readFileSync(new URL('../src/server-fonts/NotoSansDevanagari-Regular.ttf', import.meta.url))),
)
const naiveIds = (s: string) => [...s].map((ch) => font.glyphForCodePoint(ch.codePointAt(0)!).id)

async function main() {
  await test('hasDevanagari', () => {
    assert.equal(hasDevanagari('नई दिल्ली'), true)
    assert.equal(hasDevanagari('New Delhi'), false)
  })

  await test('दिल्ली: i-matra drawn first, ल्ल joined, not code-point order', async () => {
    const shaped = await shapeWordWithPosterFont('दिल्ली', 30)
    const naive = naiveIds('दिल्ली')
    const iMatra = font.glyphForCodePoint(0x093f).id
    // Code-point order puts द before ि; shaped output puts ि first.
    assert.equal(naive[1], iMatra)
    assert.notEqual(shaped.glyphIds[0], naive[0])
    assert.notDeepEqual(shaped.glyphIds, naive)
    // The half-ल conjunct is one glyph: fewer glyphs than code points.
    assert.ok(shaped.glyphIds.length < naive.length, `${shaped.glyphIds} vs ${naive}`)
  })

  await test('shaped word is an SVG of glyph outlines with a real size', async () => {
    const shaped = await shapeWordWithPosterFont('नई', 30)
    assert.match(shaped.svg, /^<svg [^>]*width="\d+" height="\d+"/)
    assert.ok((shaped.svg.match(/<path /g) || []).length >= 2)
    assert.ok(shaped.width > 20 && shaped.height >= 30)
  })

  await test('rendered poster text: Devanagari -> shaped images, Latin -> plain text', async () => {
    const posterText = await loadPosterText()
    assert.equal(posterText('Open Mic Night', { size: 30, color: '#fff' }), 'Open Mic Night')
    const node = posterText('Blue Tokai, नई दिल्ली', { size: 30, color: '#fff' }) as { props: { children: { type: string; props: { src: string } }[] } }
    const parts = node.props.children
    assert.equal(parts.length, 4)
    // Latin words stay text (poster serif); Devanagari words are shaped images.
    assert.deepEqual(parts.map((p) => p.type), ['div', 'div', 'img', 'img'])
    for (const img of parts.slice(2)) assert.match(img.props.src, /^data:image\/svg\+xml;base64,/)
  })

  await test('rendered PNG through next/og has ink for the shaped text', async () => {
    const { ImageResponse } = await import('next/og')
    const posterText = await loadPosterText()
    const React = await import('react')
    const el = React.createElement('div', { style: { display: 'flex', width: 400, height: 80, background: '#ffffff' } }, posterText('नई दिल्ली', { size: 40, color: '#000000' }))
    const res = new ImageResponse(el, { width: 400, height: 80 })
    const png = Buffer.from(await res.arrayBuffer())
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.ok(png.length > 1000, `png ${png.length} bytes`)
  })

  await test('both poster routes pass title, venue and names through posterText', () => {
    const org = read('src/app/api/posters/organiser/[eventId]/route.tsx')
    assert.match(org, /posterText\(event\.title/)
    assert.match(org, /posterText\(`\$\{event\.venue\.name\}, \$\{event\.venue\.city\}`/)
    assert.match(org, /posterText\(entry\.name/)
    const art = read('src/app/api/posters/artist/[performanceId]/route.tsx')
    assert.match(art, /posterText\(artistName/)
    assert.match(art, /posterText\(performance\.event\.title/)
    assert.match(art, /posterText\(`\$\{performance\.event\.venue\.name\}/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
