// BUG-2612-028 - the per-script font chooser for server PDFs
// (src/lib/pdf-fonts.ts): Devanagari U+0900-U+097F -> Noto Sans
// Devanagari, everything else -> Noto Sans; spaces/punctuation stay in
// the run they sit in.
//
//   npx tsx scripts/pdf-fonts.test.ts
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { embedPdfFonts, isDevanagari, scriptRuns } from '../src/lib/pdf-fonts'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  await test('range edges', () => {
    assert.equal(isDevanagari(0x08ff), false)
    assert.equal(isDevanagari(0x0900), true)
    assert.equal(isDevanagari(0x0928), true) // न, the char that threw
    assert.equal(isDevanagari(0x097f), true)
    assert.equal(isDevanagari(0x0980), false) // Bengali
  })

  await test('empty and pure strings', () => {
    assert.deepEqual(scriptRuns(''), [])
    assert.deepEqual(scriptRuns('Pune'), [{ text: 'Pune', script: 'latin' }])
    assert.deepEqual(scriptRuns('पुणे'), [{ text: 'पुणे', script: 'deva' }])
  })

  await test('a Hindi phrase with spaces stays one run', () => {
    assert.deepEqual(scriptRuns('संगीत संध्या'), [{ text: 'संगीत संध्या', script: 'deva' }])
  })

  await test('mixed text splits at script changes, comma stays with its run', () => {
    assert.deepEqual(scriptRuns('नाट्यगृह, Pune'), [
      { text: 'नाट्यगृह, ', script: 'deva' },
      { text: 'Pune', script: 'latin' },
    ])
    assert.deepEqual(scriptRuns('Studio — कोथरूड'), [
      { text: 'Studio — ', script: 'latin' },
      { text: 'कोथरूड', script: 'deva' },
    ])
  })

  await test('leading spaces take the script that follows', () => {
    assert.deepEqual(scriptRuns('  पुणे'), [{ text: '  पुणे', script: 'deva' }])
  })

  await test('embedded fonts measure and draw both scripts', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([200, 200])
    const fonts = await embedPdfFonts(doc)
    const w = fonts.regular.widthOfTextAtSize('नमस्ते Pune ₹500', 12)
    assert.ok(w > 0)
    assert.ok(fonts.bold.widthOfTextAtSize('Pune', 12) > 0)
    fonts.bold.draw(page, 'नमस्ते Pune ₹500', { x: 10, y: 10, size: 12, color: { type: 'RGB', red: 0, green: 0, blue: 0 } as never })
    const bytes = await doc.save()
    assert.ok(bytes.length > 0)
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
