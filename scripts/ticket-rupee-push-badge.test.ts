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
    const { data, info } = await sharp(read('public/push-badge-96.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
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
    assert.match(sw, /badge: '\/push-badge-96\.png'/)
    assert.doesNotMatch(sw, /badge: '\/icon-192x192\.png'/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
