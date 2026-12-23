// B6 item 4 (23 Dec phone test) - Devanagari on the share posters.
// next/og (Satori) draws glyphs in code-point order and does no Indic
// shaping, so "नई दिल्ली" came out with the i-matra after its consonant and
// no conjuncts, even with Noto Sans Devanagari loaded. The ticket PDF is
// right because @pdf-lib/fontkit shapes it. Here fontkit shapes any text
// with Devanagari and each word is handed to Satori as an SVG of the
// already-shaped glyph outlines, so Satori only has to place a picture.
// Latin-only text is left to Satori and the poster serif as before.
import 'regenerator-runtime/runtime'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import fontkit from '@pdf-lib/fontkit'
import type { ReactNode } from 'react'

type FkGlyph = { id: number; path: { toSVG(): string } }
type FkFont = {
  unitsPerEm: number
  ascent: number
  descent: number
  layout(text: string): { glyphs: FkGlyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] }
}

export function hasDevanagari(text: string): boolean {
  return /[ऀ-ॿ꣠-ꣿ]/.test(text)
}

export type ShapedWord = { svg: string; width: number; height: number; glyphIds: number[] }

/** One word, shaped by fontkit, as a standalone SVG (font size in px). */
export function shapeWord(font: FkFont, word: string, fontSize: number, color: string): ShapedWord {
  const scale = fontSize / font.unitsPerEm
  const run = font.layout(word)
  const ascent = font.ascent * scale
  const height = Math.ceil((font.ascent - font.descent) * scale)
  let x = 0
  const paths: string[] = []
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i]
    const d = g.path.toSVG()
    if (d) {
      const tx = (x + p.xOffset * scale).toFixed(2)
      const ty = (ascent - p.yOffset * scale).toFixed(2)
      paths.push(`<path transform="translate(${tx} ${ty}) scale(${scale.toFixed(5)} ${(-scale).toFixed(5)})" d="${d}"/>`)
    }
    x += p.xAdvance * scale
  })
  const width = Math.max(1, Math.ceil(x))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><g fill="${color}">${paths.join('')}</g></svg>`
  return { svg, width, height, glyphIds: run.glyphs.map((g) => g.id) }
}

const FONT_DIR = path.join(process.cwd(), 'src', 'server-fonts')
let fontsPromise: Promise<{ regular: FkFont; bold: FkFont }> | null = null
function loadFonts() {
  if (!fontsPromise) {
    fontsPromise = Promise.all([
      readFile(path.join(FONT_DIR, 'NotoSansDevanagari-Regular.ttf')),
      readFile(path.join(FONT_DIR, 'NotoSansDevanagari-Bold.ttf')),
    ]).then(([r, b]) => ({
      regular: (fontkit as unknown as { create(b: Uint8Array): FkFont }).create(new Uint8Array(r)),
      bold: (fontkit as unknown as { create(b: Uint8Array): FkFont }).create(new Uint8Array(b)),
    }))
    fontsPromise.catch(() => { fontsPromise = null })
  }
  return fontsPromise
}

export type PosterTextFn = (text: string, opts: { size: number; weight?: number; color: string }) => ReactNode

/**
 * Loads the fonts once, then gives a sync helper for the poster JSX: plain
 * text stays text; text with Devanagari becomes a wrapping row of shaped
 * word images.
 */
export async function loadPosterText(): Promise<PosterTextFn> {
  const fonts = await loadFonts()
  // eslint-disable-next-line react/display-name -- a render helper, not a component
  return (text, { size, weight = 400, color }) => {
    if (!text || !hasDevanagari(text)) return text
    const font = weight >= 600 ? fonts.bold : fonts.regular
    const gap = Math.round(size * 0.28)
    const words = text.split(/\s+/).filter(Boolean)
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
        {words.map((w, i) => {
          const marginRight = i < words.length - 1 ? `${gap}px` : 0
          // A Latin word in a mixed line ("Blue Tokai, नई दिल्ली") stays
          // text in the poster serif; Noto Sans Devanagari has no Latin.
          if (!hasDevanagari(w)) return <div key={i} style={{ display: 'flex', marginRight }}>{w}</div>
          const s = shapeWord(font, w, size, color)
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={`data:image/svg+xml;base64,${Buffer.from(s.svg).toString('base64')}`} width={s.width} height={s.height} alt="" style={{ marginRight }} />
          )
        })}
      </div>
    )
  }
}

/** For tests: shape with the bundled Noto Sans Devanagari. */
export async function shapeWordWithPosterFont(word: string, fontSize: number, weight: 400 | 700 = 400): Promise<ShapedWord> {
  const fonts = await loadFonts()
  return shapeWord(weight === 700 ? fonts.bold : fonts.regular, word, fontSize, '#000') // token-ok(hex-color-literal): test-only glyph fill for fontkit shaping, not a CSS colour
}
