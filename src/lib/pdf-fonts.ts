// @pdf-lib/fontkit's Indic shaper (Devanagari conjuncts/matras) is
// transpiled generator code that expects a global regeneratorRuntime;
// without it any Devanagari layout throws "regeneratorRuntime is not
// defined". Must load before fontkit lays out text.
import "regenerator-runtime/runtime"
import { readFile } from "node:fs/promises"
import path from "node:path"
import fontkit from "@pdf-lib/fontkit"
import type { PDFDocument, PDFFont, PDFPage, RGB } from "pdf-lib"

// ---------------------------------------------------------------------------
// BUG-2612-028 - Unicode fonts for server-side PDFs.
//
// pdf-lib's 14 StandardFonts only encode WinAnsi (Latin-1-ish), so a
// venue address in Devanagari ("न", U+0928) threw "WinAnsi cannot
// encode" and the ticket PDF (download AND the email attachment)
// failed. Every PDF text run now goes through Noto Sans (Latin, ₹, —,
// ·) or Noto Sans Devanagari, embedded as a subset via fontkit.
//
// The .ttf files live in src/server-fonts/ (server-only; never shipped
// to the browser). next.config.ts adds them to the /api/** traces so
// they are present in the serverless bundle.
//
// The text of one drawText call is split into runs by script
// (`scriptRuns`): Devanagari (U+0900-U+097F) goes to the Devanagari
// font, everything else to Noto Sans. Spaces and punctuation stay with
// the run they sit in, so "नाट्यगृह, Pune" is two runs. Characters
// neither font has (emoji, other Indic scripts) draw as an empty box
// instead of throwing: the PDF always generates.
// ---------------------------------------------------------------------------

export type Script = "latin" | "deva"
export type TextRun = { text: string; script: Script }

const DEVA_START = 0x0900
const DEVA_END = 0x097f

export function isDevanagari(cp: number): boolean {
  return cp >= DEVA_START && cp <= DEVA_END
}

// Neutral = takes the script of the run it is in (space, ZWJ/ZWNJ,
// basic punctuation), so a Hindi phrase stays one shaped run.
function isNeutral(cp: number): boolean {
  return cp === 0x20 || cp === 0x200c || cp === 0x200d || cp === 0x2c || cp === 0x2e || cp === 0x2d
}

/** Split text into runs of one script each. Empty text -> []. */
export function scriptRuns(text: string): TextRun[] {
  const runs: TextRun[] = []
  let current: TextRun | null = null
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    const script: Script | null = isNeutral(cp) ? null : isDevanagari(cp) ? "deva" : "latin"
    if (!current) {
      current = { text: ch, script: script ?? "latin" }
      continue
    }
    if (script === null || script === current.script) {
      current.text += ch
    } else if (current.text.trim() === "") {
      // Leading neutrals take the script of what follows.
      current = { text: current.text + ch, script }
    } else {
      runs.push(current)
      current = { text: ch, script }
    }
  }
  if (current) runs.push(current)
  return runs
}

const FONT_DIR = path.join(process.cwd(), "src", "server-fonts")
const FILES = {
  latin: "NotoSans-Regular.ttf",
  latinBold: "NotoSans-Bold.ttf",
  deva: "NotoSansDevanagari-Regular.ttf",
  devaBold: "NotoSansDevanagari-Bold.ttf",
} as const

const bytesCache = new Map<string, Promise<Uint8Array>>()
function fontBytes(file: string): Promise<Uint8Array> {
  let p = bytesCache.get(file)
  if (!p) {
    p = readFile(path.join(FONT_DIR, file)).then((b) => new Uint8Array(b))
    p.catch(() => bytesCache.delete(file))
    bytesCache.set(file, p)
  }
  return p
}

/**
 * A font that picks Noto Sans or Noto Sans Devanagari per run. Has the
 * same `widthOfTextAtSize` as a PDFFont, so wrap/truncate helpers work
 * unchanged, plus `draw` for multi-run text.
 */
export type MixedFont = {
  widthOfTextAtSize(text: string, size: number): number
  draw(page: PDFPage, text: string, opts: { x: number; y: number; size: number; color: RGB; opacity?: number }): void
}

function mixedFont(latin: PDFFont, deva: PDFFont): MixedFont {
  const fontFor = (s: Script) => (s === "deva" ? deva : latin)
  return {
    widthOfTextAtSize(text, size) {
      return scriptRuns(text).reduce((w, r) => w + fontFor(r.script).widthOfTextAtSize(r.text, size), 0)
    },
    draw(page, text, opts) {
      let x = opts.x
      for (const r of scriptRuns(text)) {
        const font = fontFor(r.script)
        page.drawText(r.text, { ...opts, x, font })
        x += font.widthOfTextAtSize(r.text, opts.size)
      }
    },
  }
}

export type PdfFonts = { regular: MixedFont; bold: MixedFont }

/** Embed the Unicode fonts (subset) into `doc`. */
export async function embedPdfFonts(doc: PDFDocument): Promise<PdfFonts> {
  doc.registerFontkit(fontkit)
  const [latin, latinBold, deva, devaBold] = await Promise.all(
    [FILES.latin, FILES.latinBold, FILES.deva, FILES.devaBold].map(async (f) =>
      doc.embedFont(await fontBytes(f), { subset: true }),
    ),
  )
  return { regular: mixedFont(latin, deva), bold: mixedFont(latinBold, devaBold) }
}
