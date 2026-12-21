// GEN-2612-016 - the You're-going Share button: Web Share API where the
// device has it, else copy the link (src/lib/share-link.ts).
//
//   npx tsx scripts/share-link.test.ts
import assert from 'node:assert/strict'
import { shareLink } from '../src/lib/share-link'

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const data = { url: 'https://aforaudience.com/events/e1', title: 'Open Mic Night' }

async function main() {
  await test('Web Share available -> shared', async () => {
    let got: unknown = null
    assert.equal(await shareLink(data, { share: async (d) => { got = d } }), 'shared')
    assert.deepEqual(got, data)
  })
  await test('user closes the sheet -> cancelled, no copy', async () => {
    let copied = false
    const r = await shareLink(data, {
      share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) },
      clipboard: { writeText: async () => { copied = true } },
    })
    assert.equal(r, 'cancelled')
    assert.equal(copied, false)
  })
  await test('no Web Share -> link copied', async () => {
    let copied = ''
    assert.equal(await shareLink(data, { clipboard: { writeText: async (t) => { copied = t } } }), 'copied')
    assert.equal(copied, data.url)
  })
  await test('share throws (not abort) -> falls back to copy', async () => {
    const r = await shareLink(data, { share: async () => { throw new Error('NotAllowed') }, clipboard: { writeText: async () => {} } })
    assert.equal(r, 'copied')
  })
  await test('nothing available -> failed (screen shows the URL)', async () => {
    assert.equal(await shareLink(data, {}), 'failed')
    assert.equal(await shareLink(data, { clipboard: { writeText: async () => { throw new Error('denied') } } }), 'failed')
  })
  console.log(`\n${passed} passed`)
}
main().catch((e) => { console.error(e); process.exit(1) })
