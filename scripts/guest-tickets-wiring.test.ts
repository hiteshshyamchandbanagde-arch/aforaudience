// B3 (23 Dec) - the one-seat rule, "guests follow the ticket" and the
// guest ticket are enforced on the server where they belong. Source-level
// checks (the routes need a DB) plus a real guest PDF render.
// Fails on origin/qa: none of this wiring exists there.
//
//   npx tsx scripts/guest-tickets-wiring.test.ts
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

process.env.DATABASE_URL ??= 'postgresql://placeholder@localhost:5432/none'

let passed = 0
async function test(name: string, fn: () => void | Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (f: string) => readFileSync(f, 'utf8')

async function main() {
  await test('migration + schema: CompanionTag.guestCode nullable unique', () => {
    const sql = read('prisma/migrations/20261223120000_companion_guest_code/migration.sql')
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "guestCode" TEXT/)
    assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS "CompanionTag_guestCode_key"/)
    assert.match(read('prisma/schema.prisma'), /guestCode String\? @unique/)
  })

  await test('A1: tagging someone who has a seat is refused', () => {
    const s = read('src/app/api/bookings/[id]/companions/route.ts')
    assert.match(s, /userHasSeat\(uid, booking\.eventId\)/)
    assert.match(s, /alreadyGoingMessage\(/)
  })

  await test('A2: accepting while holding a seat is refused; unconfirmed booking never usable', () => {
    const s = read('src/app/api/companions/[tagId]/respond/route.ts')
    assert.match(s, /body\.accept && \(await userHasSeat\(/)
    assert.match(s, /ACCEPT_HAS_SEAT_MESSAGE/)
    assert.match(s, /tagLive\(tag\.booking\.status\)/)
    assert.match(s, /ensureGuestCode\(tagId\)/)
  })

  await test('A3/B1: confirm-time hook releases a guest seat and tells deferred guests', () => {
    assert.match(read('src/lib/ticket-delivery.ts'), /await onBookingConfirmedGuests\(bookingId\)/)
    const srv = read('src/lib/guest-seat.server.ts')
    assert.match(srv, /status: 'DECLINED'/)
    assert.match(read('src/app/api/bookings/[id]/companions/route.ts'), /tagLive\(booking\.status\) \? addUserIds : \[\]/)
  })

  await test('B1/B2: guest inbox and badge only show tags on CONFIRMED bookings', () => {
    assert.match(read('src/app/api/companions/mine/route.ts'), /booking: \{ status: 'CONFIRMED' \}/)
    assert.match(read('src/app/api/companions/pending-count/route.ts'), /booking: \{ status: 'CONFIRMED' \}/)
  })

  await test('B2: buyer cancel and organiser cancel push the guests', () => {
    // B4 part 2 (23 Dec): + the reason, so guests are told why after a venue / schedule change.
    assert.match(read('src/lib/booking-cancel-push.server.ts'), /notifyGuestsOfCancel\(bookingId, 'HOST', reason\)/)
    // B4 C (23 Dec): Cancel event's work moved to the shared cancelEvent; B9-9: who cancelled is passed on.
    assert.match(read('src/lib/event-cancel.server.ts'), /notifyGuestsOfCancel\(bid, by === 'system' \? 'SYSTEM' : 'ORGANISER'\)/)
    assert.match(read('src/app/api/events/[id]/cancel/route.ts'), /cancelEvent\(/)
  })

  await test('C3: check-in takes guest codes, decides under a row lock', () => {
    const s = read('src/app/api/events/[id]/checkin/route.ts')
    assert.match(s, /normalizeGuestCode\(code\)/)
    assert.match(s, /FOR UPDATE/)
    assert.match(s, /buyerDoorDecision\(/)
    assert.match(s, /guestDoorDecision\(/)
    assert.match(s, /CANCELLED_DO_NOT_ADMIT/)
    const c = read('src/app/api/events/[id]/checkin/companion/route.ts')
    assert.match(c, /FOR UPDATE/)
    assert.match(c, /guestDoorDecision\(/)
  })

  await test('C2: guest ticket PDF route exists and renders GUEST TICKET - ADMIT 1, no price', async () => {
    assert.ok(existsSync('src/app/api/companions/[tagId]/ticket/route.ts'))
    const pdfSrc = read('src/lib/ticket-pdf.ts')
    assert.match(pdfSrc, /"GUEST TICKET - ADMIT 1"/)
    assert.match(pdfSrc, /t\.guest \? \[\] : ticketAmountRows\(t\)/)
    const { generateTicketPdf, ticketPdfColorsFrom } = await import('../src/lib/ticket-pdf')
    const { DEFAULT_TOKEN_VALUES } = await import('../src/lib/design-tokens')
    const colors = ticketPdfColorsFrom({
      '--afa-ink': DEFAULT_TOKEN_VALUES['--afa-ink'],
      '--afa-cream': DEFAULT_TOKEN_VALUES['--afa-cream'],
      '--afa-fill-solid': DEFAULT_TOKEN_VALUES['--afa-fill-solid'],
    })
    const bytes = await generateTicketPdf({
      bookingId: 'b1', ticketCode: null, eventTitle: 'Jazz Night', eventDate: new Date('2026-12-24T00:00:00Z'),
      eventStartTime: '19:00', eventEndTime: '21:00', venueName: 'Hall', venueCity: 'Pune', seats: {},
      totalAmount: 0, subtotalAmount: 0, bookingFeeAmount: 0, attendeeName: 'Omkar', purchasedAt: new Date(),
      guest: { hostName: 'Atul', guestCode: 'AFG-2345-6789' },
    }, colors)
    assert.ok(bytes.length > 1000)
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-')
  })

  await test('FIX-1: door routes pass accepted guests; buyer scan returns the guest list', () => {
    const c = read('src/app/api/events/[id]/checkin/route.ts')
    assert.match(c, /acceptedGuests: tags\.length/)
    assert.equal((c.match(/\.\.\.\(await guestSeats\(tx, /g) || []).length, 2)
    assert.match(c, /const guests = await guestList\(booking\.id\)/)
    assert.match(c, /guests,\n\s+ok: false,\n\s+reason: door\.d\.reason/)
    const cc = read('src/app/api/events/[id]/checkin/companion/route.ts')
    assert.match(cc, /FOR UPDATE/)
    assert.match(cc, /guestsIn, acceptedGuests, guestCheckedInAt/)
  })

  await test('FIX-1 rule 6: no tag added or accepted once the buyer is in', () => {
    const t = read('src/app/api/bookings/[id]/companions/route.ts')
    assert.match(t, /guestChangeBlocked\(booking\.checkedInAt\)/)
    const r = read('src/app/api/companions/[tagId]/respond/route.ts')
    assert.match(r, /FOR UPDATE[\s\S]*guestChangeBlocked\(b\?\.checkedInAt\)[\s\S]*companionTag\.update/)
  })

  await test('C4: no tagging box on a 1-seat booking; search hides once every extra seat is tagged', () => {
    const t = read('src/components/CompanionTagger.tsx')
    assert.match(t, /if \(companionMax === 0 && companionTags\.length === 0\) return null/)
    assert.match(t, /companionTags\.filter\(\(t\) => t\.status !== 'DECLINED'\)\.length >= companionMax/)
  })

  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
