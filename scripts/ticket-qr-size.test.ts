// B7 item 3 (23 Dec) - the on-screen ticket QR had no quiet zone (margin 0
// on a dark card). It now draws a white quiet zone of 4 modules; the
// guest QR is at least 140 px and the buyer QR a scannable 104 px.
//
//   npx tsx scripts/ticket-qr-size.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import QRCode from 'qrcode'

const page = readFileSync(new URL('../src/app/tickets/page.tsx', import.meta.url), 'utf8')
// B7 FIX-2 - the QR drawing moved into the tap-to-enlarge component; same checks there.
const qr = readFileSync(new URL('../src/components/TicketQrFullscreen.tsx', import.meta.url), 'utf8')

assert.match(qr, /const QR_QUIET_ZONE = 4\b/)
assert.equal((qr.match(/QRCode\.toDataURL\(value, \{ margin: QR_QUIET_ZONE,[^}]*light: '#ffffff'/g) ?? []).length, 2, 'card QR and full-screen QR both draw the quiet zone')
assert.doesNotMatch(qr, /QRCode\.toDataURL\(value, \{ margin: 0/)
assert.doesNotMatch(page, /QRCode\.toDataURL/)
console.log('ok - white quiet zone of 4 modules')

const guest = page.match(/<TicketQrButton value=\{t\.guestCode\} size=\{(\d+)\}/)
assert.ok(guest && Number(guest[1]) >= 140, 'guest QR >= 140 px')
const buyer = page.match(/<TicketQrButton value=\{b\.id\} size=\{(\d+)\}/)
assert.ok(buyer && Number(buyer[1]) >= 100, 'buyer QR >= 100 px')
console.log('ok - guest QR >= 140 px, buyer QR >= 100 px')

// At those sizes every module is at least 2 screen px, margin included.
async function main() {
  const { modules } = QRCode.create('AFG-ABCD-EFGH', {})
  assert.ok(140 / (modules.size + 8) >= 2)
  const id = QRCode.create('cmabcdefghijklmnopqrstuvw', {}).modules.size
  assert.ok(104 / (id + 8) >= 2)
  console.log('ok - at least 2 px per module\n\n3 passed')
}
main().catch((e) => { console.error(e); process.exit(1) })
