// BUG-2612-028 - the ticket download error is a friendly page for a
// browser (Retry + My Tickets), never raw JSON.
//
//   npx tsx scripts/ticket-download-error.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { ticketErrorRedirect } from '../src/lib/ticket-download-error'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const browser = (url: string) => new Request(url, { headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } })

test('browser request -> /tickets/ticket-error/ with the booking id', () => {
  const u = ticketErrorRedirect(browser('https://qa.example.com/api/bookings/cmx1/ticket'), 'cmx1')
  assert.equal(u?.toString(), 'https://qa.example.com/tickets/ticket-error/?booking=cmx1')
})

test('no booking id -> page without the param', () => {
  const u = ticketErrorRedirect(browser('https://qa.example.com/api/bookings/x/ticket'), null)
  assert.equal(u?.toString(), 'https://qa.example.com/tickets/ticket-error/')
})

test('API caller (fetch, JSON) keeps the JSON error', () => {
  assert.equal(ticketErrorRedirect(new Request('https://qa.example.com/x', { headers: { accept: 'application/json' } }), 'b'), null)
  assert.equal(ticketErrorRedirect(new Request('https://qa.example.com/x'), 'b'), null)
})

test('the route uses it in its catch, the page exists with Retry + My Tickets', () => {
  const route = readFileSync('src/app/api/bookings/[id]/ticket/route.ts', 'utf8')
  assert.match(route, /ticketErrorRedirect\(req, bookingIdForError\)/)
  assert.ok(existsSync('src/app/tickets/ticket-error/page.tsx'))
  const client = readFileSync('src/app/tickets/ticket-error/TicketErrorClient.tsx', 'utf8')
  assert.match(client, /data-afa-ticket-retry/)
  assert.match(client, /href="\/tickets\/"/)
})

console.log(`\n${passed} passed`)
