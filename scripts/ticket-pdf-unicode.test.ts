// BUG-2612-028 - the ticket PDF must generate for non-Latin text.
// QA booking cmxwvxpht000002mminn14ny6 (venue address in Devanagari)
// threw pdf-lib's `WinAnsi cannot encode "न" (0x0928)` because the PDF
// used the 14 StandardFonts; the download showed raw JSON and the
// ticket email was never sent. Fails on origin/qa (throws), passes with
// the embedded Noto fonts (src/lib/pdf-fonts.ts).
//
//   npx tsx scripts/ticket-pdf-unicode.test.ts
//
// ticket-pdf.ts imports the design-token resolver, which builds a
// Prisma client at import time; colours are passed in, so it is never
// queried and a placeholder DATABASE_URL is enough.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

process.env.DATABASE_URL ??= 'postgresql://placeholder@localhost:5432/none'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  const { generateTicketPdf, ticketPdfColorsFrom } = await import('../src/lib/ticket-pdf')
  const { DEFAULT_TOKEN_VALUES } = await import('../src/lib/design-tokens')
  const colors = ticketPdfColorsFrom({
    '--afa-ink': DEFAULT_TOKEN_VALUES['--afa-ink'],
    '--afa-cream': DEFAULT_TOKEN_VALUES['--afa-cream'],
    '--afa-fill-solid': DEFAULT_TOKEN_VALUES['--afa-fill-solid'],
  })

  const base = {
    bookingId: 'cmxwvxpht000002mminn14ny6',
    ticketCode: 'AFA-TEST1',
    eventTitle: 'Evening Raga',
    eventDate: new Date('2026-12-28T00:00:00Z'),
    eventStartTime: '19:00',
    eventEndTime: '21:00',
    venueName: 'Studio',
    venueCity: 'Pune',
    seats: { General: 3 },
    totalAmount: 600,
    subtotalAmount: 600,
    bookingFeeAmount: 0,
    attendeeName: 'Poonam',
    purchasedAt: new Date('2026-12-21T10:00:00Z'),
  }

  await test('Devanagari venue name and address (the QA booking) -> PDF bytes, no throw', async () => {
    const bytes = await generateTicketPdf(
      { ...base, venueName: 'बालगंधर्व रंगमंदिर, जंगली महाराज रस्ता', venueCity: 'पुणे' },
      colors,
    )
    assert.ok(bytes.length > 1000, `expected a real PDF, got ${bytes.length} bytes`)
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-')
  })

  await test('Marathi/Hindi title, attendee and companion names render', async () => {
    const bytes = await generateTicketPdf(
      {
        ...base,
        eventTitle: 'संगीत संध्या — शास्त्रीय गायन मैफल',
        attendeeName: 'पूनम देशपांडे',
        companions: [{ name: 'राहुल', status: 'ACCEPTED' }],
        payAtEntry: true,
      },
      colors,
    )
    assert.ok(bytes.length > 1000)
  })

  await test('mixed Latin + Devanagari + rupee sign + emoji never throws', async () => {
    const bytes = await generateTicketPdf(
      { ...base, eventTitle: 'Jazz Night 🎷 जॅझ ₹ ·', venueName: 'Café Mocha, कोथरूड', bookingFeeAmount: 20, totalAmount: 620 },
      colors,
    )
    assert.ok(bytes.length > 1000)
  })

  await test('no server PDF/image generator uses the WinAnsi StandardFonts', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(e.name) && /StandardFonts\./.test(readFileSync(p, 'utf8'))) offenders.push(p)
      }
    }
    walk(path.join(process.cwd(), 'src'))
    assert.deepEqual(offenders, [])
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
