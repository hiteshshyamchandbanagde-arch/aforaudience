// BUG-2612-028 - when the ticket PDF cannot be made, the ticket email
// still goes: no "attached PDF" claim, the QR inline (cid:ticket-qr)
// and a link to My Tickets. With a PDF the mail reads as before.
//
//   npx tsx scripts/ticket-email-fallback.test.ts
import assert from 'node:assert/strict'

process.env.DATABASE_URL ??= 'postgresql://placeholder@localhost:5432/none'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  const { renderTicketEmailHtml, emailColorsFrom, EMAIL_TOKENS } = await import('../src/lib/email')
  const { DEFAULT_TOKEN_VALUES } = await import('../src/lib/design-tokens')
  const colors = emailColorsFrom(Object.fromEntries(EMAIL_TOKENS.map((k) => [k, DEFAULT_TOKEN_VALUES[k]])) as never)
  const input = {
    attendeeName: 'पूनम',
    eventTitle: 'संगीत संध्या',
    eventDateHuman: '28 Dec 2026 at 19:00',
    venueLine: 'बालगंधर्व रंगमंदिर, पुणे',
    seatsSummary: 'General × 3',
    totalAmount: 0,
    subtotalAmount: 0,
    bookingFeeAmount: 0,
    bookingId: 'cmx1',
    ticketCode: 'AFA-TEST',
  }

  await test('with the PDF: says attached, no inline QR', () => {
    const html = renderTicketEmailHtml({ ...input, ticketPdf: new Uint8Array([1]) }, colors)
    assert.match(html, /attached to this email as a PDF/)
    assert.doesNotMatch(html, /cid:ticket-qr/)
  })

  await test('ticketPdf left out (older callers): unchanged "attached" mail', () => {
    assert.match(renderTicketEmailHtml(input, colors), /attached to this email as a PDF/)
  })

  await test('without the PDF: no "attached" claim, inline QR, My Tickets link', () => {
    const html = renderTicketEmailHtml(
      { ...input, ticketPdf: null, ticketQrPng: new Uint8Array([1]), ticketsUrl: 'https://aforaudience.com/tickets/' },
      colors,
    )
    assert.doesNotMatch(html, /attached/i)
    assert.match(html, /src="cid:ticket-qr"/)
    assert.match(html, /href="https:\/\/aforaudience.com\/tickets\/"[^>]*>My Tickets<\/a>/)
    assert.match(html, /संगीत संध्या/)
  })

  console.log(`\n${passed} passed`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
