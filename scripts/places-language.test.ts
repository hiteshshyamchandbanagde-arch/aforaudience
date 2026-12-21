// BUG-2612-030 - every Google Places call whose result is STORED asks
// for English (languageCode=en), so a venue created on a Hindi-language
// phone saves city "New Delhi", not "नई दिल्ली". Stubs fetch and checks
// the outgoing requests. Run with tsx:
//
//   npx tsx scripts/places-language.test.ts
import assert from 'node:assert/strict'
import { autocompletePlaces, getPlaceDetails } from '../src/lib/places'

process.env.GOOGLE_PLACES_API_KEY = 'test-key'

type Call = { url: string; init?: RequestInit }
const calls: Call[] = []
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  calls.push({ url: String(url), init })
  const body = String(url).includes(':autocomplete')
    ? { suggestions: [] }
    : { addressComponents: [{ types: ['locality'], longText: 'New Delhi' }], location: { latitude: 1, longitude: 2 } }
  return new Response(JSON.stringify(body), { status: 200 })
}) as typeof fetch

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  calls.length = 0
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

async function main() {
  for (const mode of ['city', 'address'] as const) {
    await test(`autocomplete (${mode}) asks for English`, async () => {
      await autocompletePlaces('nai dilli', 'tok', mode)
      assert.equal(calls.length, 1)
      const body = JSON.parse(String(calls[0].init?.body))
      assert.equal(body.languageCode, 'en')
    })
  }

  for (const includeAddress of [false, true]) {
    await test(`place details (includeAddress=${includeAddress}) asks for English`, async () => {
      await getPlaceDetails('place/1', 'tok', includeAddress)
      assert.equal(calls.length, 1)
      const u = new URL(calls[0].url)
      assert.equal(u.searchParams.get('languageCode'), 'en')
      assert.equal(u.searchParams.get('sessionToken'), 'tok')
    })
  }

  console.log(`\n${passed} passed`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
