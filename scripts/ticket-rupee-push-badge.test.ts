// B6 item 11 - the ticket PDF says ₹, not "INR"; the push badge is a
// transparent single-colour image (Android showed a white square because
// the badge was the full-colour app icon). Run with:
//
//   npx tsx scripts/ticket-rupee-push-badge.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'

process.env.DATABASE_URL ??= 'postgresql://placeholder@localhost:5432/none'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url))

async function main() {
  const { ticketAmountRows } = await import('../src/lib/ticket-amount-label')

  await test('every ticket amount row uses ₹ and never INR', () => {
    const cases = [
      { totalAmount: 1050, subtotalAmount: 1000, bookingFeeAmount: 50 },
      { totalAmount: 800, subtotalAmount: 800, bookingFeeAmount: 0 },
      { totalAmount: 800, subtotalAmount: 800, bookingFeeAmount: 0, payAtEntry: true },
    ]
    for (const c of cases) {
      for (const r of ticketAmountRows(c)) {
        assert.doesNotMatch(r.value, /INR/, JSON.stringify(r))
        assert.match(r.value, /₹\d/, JSON.stringify(r))
      }
    }
  })

  await test('the ticket PDF renders with ₹ amounts (Noto Sans has U+20B9)', async () => {
    const { generateTicketPdf, ticketPdfColorsFrom } = await import('../src/lib/ticket-pdf')
    const { DEFAULT_TOKEN_VALUES } = await import('../src/lib/design-tokens')
    const colors = ticketPdfColorsFrom({
      '--afa-ink': DEFAULT_TOKEN_VALUES['--afa-ink'],
      '--afa-cream': DEFAULT_TOKEN_VALUES['--afa-cream'],
      '--afa-fill-solid': DEFAULT_TOKEN_VALUES['--afa-fill-solid'],
    })
    const bytes = await generateTicketPdf({
      bookingId: 'b6item11', ticketCode: 'AFA-B6R11', eventTitle: 'Rupee check', eventDate: new Date('2026-12-28T00:00:00Z'),
      eventStartTime: '19:00', eventEndTime: '21:00', venueName: 'Studio', venueCity: 'Pune', seats: { General: 2 },
      totalAmount: 1050, subtotalAmount: 1000, bookingFeeAmount: 50, attendeeName: 'Poonam', purchasedAt: new Date('2026-12-21T10:00:00Z'),
    }, colors)
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-')
    const fontkit = (await import('@pdf-lib/fontkit')).default as unknown as { create(b: Uint8Array): { hasGlyphForCodePoint(c: number): boolean } }
    for (const f of ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf']) {
      assert.ok(fontkit.create(new Uint8Array(read(`src/server-fonts/${f}`))).hasGlyphForCodePoint(0x20b9), f)
    }
  })

  await test('push badge: 96x96, transparent background, one colour (white)', async () => {
    // Batch 4 A2 item 8 - the badge file is now the simple mark (new name).
    const { data, info } = await sharp(read('public/push-badge-mark-96.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const png = { width: info.width, height: info.height, data }
    assert.equal(info.channels, 4)
    assert.equal(png.width, 96)
    assert.equal(png.height, 96)
    let opaque = 0
    let transparent = 0
    for (let i = 0; i < png.data.length; i += 4) {
      const a = png.data[i + 3]
      if (a === 0) { transparent++; continue }
      if (a > 32) {
        opaque++
        assert.ok(png.data[i] > 240 && png.data[i + 1] > 240 && png.data[i + 2] > 240, `pixel ${i / 4} not white`)
      }
    }
    assert.ok(transparent > 96 * 96 * 0.3, `only ${transparent} transparent pixels`)
    assert.ok(opaque > 96 * 96 * 0.1, `only ${opaque} drawn pixels`)
    for (const corner of [0, 95, 96 * 95, 96 * 96 - 1]) assert.equal(png.data[corner * 4 + 3], 0, `corner ${corner}`)
  })

  await test('service worker uses the badge, not the full-colour icon', () => {
    const sw = read('public/sw.js').toString()
    // Batch 4 A2 item 8 - the simple-mark badge, not the old birds badge.
    assert.match(sw, /badge: '\/push-badge-mark-96\.png'/)
    assert.doesNotMatch(sw, /push-badge-96\.png/)
    assert.doesNotMatch(sw, /badge: '\/icon-192x192\.png'/)
  })

  // Batch 4 A2 item 8 - an open Android notification showed the detailed mark
  // with the birds, a closed one the simple mark: two logos. The badge is the
  // simple mark's silhouette: its shape matches the mark-only render of the
  // same source (public/brand/newmark/splash-mark-512.png), bbox to bbox.
  await test('push badge is the silhouette of the simple mark (same shape as the app icon mark)', async () => {
    const mask = async (file: string, size: number) => {
      const img = sharp(read(file)).ensureAlpha()
      const meta = await img.metadata()
      const { data } = await img.raw().toBuffer({ resolveWithObject: true })
      let x0 = meta.width!, y0 = meta.height!, x1 = 0, y1 = 0
      for (let y = 0; y < meta.height!; y++) for (let x = 0; x < meta.width!; x++) {
        if (data[(y * meta.width! + x) * 4 + 3] > 127) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
      }
      const crop = await sharp(read(file)).ensureAlpha().extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
        .resize(size, size, { fit: 'fill' }).extractChannel(3).raw().toBuffer()
      return { bits: Array.from(crop, (v) => v > 127), aspect: (x1 - x0 + 1) / (y1 - y0 + 1) }
    }
    const badge = await mask('public/push-badge-mark-96.png', 48)
    const mark = await mask('public/brand/newmark/splash-mark-512.png', 48)
    assert.ok(Math.abs(badge.aspect - mark.aspect) < 0.05, `aspect ${badge.aspect} vs ${mark.aspect}`)
    let inter = 0, union = 0
    for (let i = 0; i < badge.bits.length; i++) { if (badge.bits[i] && mark.bits[i]) inter++; if (badge.bits[i] || mark.bits[i]) union++ }
    assert.ok(inter / union > 0.9, `shape overlap ${(inter / union).toFixed(3)}`)
    // And clearly NOT the old birds badge.
    const old = await mask('public/push-badge-96.png', 48)
    let oi = 0, ou = 0
    for (let i = 0; i < old.bits.length; i++) { if (old.bits[i] && mark.bits[i]) oi++; if (old.bits[i] || mark.bits[i]) ou++ }
    assert.ok(oi / ou < 0.9, `old badge overlap ${(oi / ou).toFixed(3)} - test would not tell them apart`)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
