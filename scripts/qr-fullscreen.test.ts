// B7 FIX-2 (Hitesh, 23 Dec) - tap the ticket QR to open it full screen.
// Pure caption + size rules, and the pieces the view must keep (white
// background, back closes it, Wake Lock released, focus back, offline).
//
//   npx tsx scripts/qr-fullscreen.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { qrFullscreenLines, qrFullscreenSize, QR_FULLSCREEN_STATE } from '../src/lib/qr-fullscreen'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const copy = { admitN: 'Admit {n}', guestAdmit: 'Guest of {host}, Admit 1' }

test('buyer: event, Admit N, ticket ref', () => {
  assert.deepEqual(qrFullscreenLines({ kind: 'buyer', eventTitle: 'Open Mic', people: 3, ref: 'AFA-7Q2K' }, copy), { title: 'Open Mic', admit: 'Admit 3', ref: 'AFA-7Q2K' })
})
test('buyer: never Admit 0', () => {
  assert.equal(qrFullscreenLines({ kind: 'buyer', eventTitle: 'x', people: 0, ref: 'r' }, copy).admit, 'Admit 1')
  assert.equal(qrFullscreenLines({ kind: 'buyer', eventTitle: 'x', people: Number.NaN, ref: 'r' }, copy).admit, 'Admit 1')
})
test('guest: Guest of {host}, Admit 1 and the guest ref', () => {
  assert.deepEqual(qrFullscreenLines({ kind: 'guest', eventTitle: 'Open Mic', host: 'Atul', ref: 'G-ABC123' }, copy), { title: 'Open Mic', admit: 'Guest of Atul, Admit 1', ref: 'G-ABC123' })
})
test('size: as large as the screen allows, room for the caption', () => {
  assert.equal(qrFullscreenSize(390, 844), 358) // width-bound on a phone
  assert.equal(qrFullscreenSize(1440, 900), 492) // height-bound on a laptop
  assert.equal(qrFullscreenSize(2560, 2560), 720) // capped
  assert.equal(qrFullscreenSize(100, 100), 160) // floor
})
test('size: never larger than the phone width minus margins', () => {
  for (const w of [320, 360, 390, 414]) assert.ok(qrFullscreenSize(w, 900) <= w - 32)
})

const view = read('src/components/TicketQrFullscreen.tsx')
test('view: white background in both themes, not a theme token', () => {
  assert.match(view, /background: '#ffffff'/)
})
test('view: back closes it (history state), Esc closes it, tap outside closes it', () => {
  assert.match(view, /history\.pushState\(\{ \[QR_FULLSCREEN_STATE\]: true \}/)
  assert.match(view, /addEventListener\('popstate'/)
  assert.match(view, /e\.key === 'Escape'/)
  assert.match(view, /e\.target === e\.currentTarget/)
})
test('view: Wake Lock requested where supported and released on close, silent otherwise', () => {
  assert.match(view, /wakeLock\?\.request\('screen'\)/)
  assert.match(view, /\.release\(\)/)
  assert.match(view, /\.catch\(\(\) => \{\}\)/)
})
test('view: the QR is drawn on the device (works offline), with its quiet zone', () => {
  assert.match(view, /QRCode\.toDataURL\(value, \{ margin: QR_QUIET_ZONE/)
  assert.doesNotMatch(view, /fetch\(/)
})

const page = read('src/app/tickets/page.tsx')
test('tickets page: buyer and guest QRs open the full-screen view from a real button', () => {
  assert.equal((page.match(/<TicketQrButton\b/g) ?? []).length, 2)
  assert.match(page, /kind: 'buyer'/)
  assert.match(page, /kind: 'guest'/)
})
test('history marker is stable', () => assert.equal(QR_FULLSCREEN_STATE, 'afaQrFullscreen'))

console.log(`\n${passed} passed`)
