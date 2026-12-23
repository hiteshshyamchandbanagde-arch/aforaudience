// B6 item 3 - one English city name per venue. Run with:
//
//   npx tsx scripts/city-english.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cityAliases, englishCityName } from '../src/lib/city-english'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('Hindi New Delhi -> New Delhi', () => {
  assert.equal(englishCityName('नई दिल्ली'), 'New Delhi')
  assert.equal(englishCityName('  नई   दिल्ली '), 'New Delhi')
})

test('other scripts and old English names map too', () => {
  assert.equal(englishCityName('मुंबई'), 'Mumbai')
  assert.equal(englishCityName('ಬೆಂಗಳೂರು'), 'Bengaluru')
  assert.equal(englishCityName('Bangalore'), 'Bengaluru')
  assert.equal(englishCityName('কলকাতা'), 'Kolkata')
  assert.equal(englishCityName('new delhi'), 'New Delhi')
})

test('zero-width joiners and NFD input still match', () => {
  assert.equal(englishCityName('नई‍ दिल्ली'), 'New Delhi')
  assert.equal(englishCityName('नई दिल्ली'.normalize('NFD')), 'New Delhi')
})

test('unknown names come back trimmed, nullish passes through', () => {
  assert.equal(englishCityName(' Ballari '), 'Ballari')
  assert.equal(englishCityName(null), null)
  assert.equal(englishCityName(undefined), undefined)
})

test('cityAliases covers stored Hindi rows when filtering by English', () => {
  const a = cityAliases('New Delhi')
  assert.ok(a.includes('New Delhi'))
  assert.ok(a.includes('नई दिल्ली'))
  assert.deepEqual(cityAliases('Ballari'), ['Ballari'])
  assert.ok(cityAliases('नई दिल्ली').includes('New Delhi'))
})

test('venue save routes store the English name', () => {
  for (const p of ['src/app/api/venues/route.ts', 'src/app/api/venues/[id]/route.ts']) {
    assert.match(read(p), /const city = englishCityName\(rawCity\)/, p)
  }
})

test('city filters and the city list use the mapping', () => {
  assert.match(read('src/app/api/events/route.ts'), /city: \{ in: cityAliases\(city\) \}/)
  assert.match(read('src/app/api/events/upcoming/route.ts'), /city: \{ in: cityAliases\(city\) \}/)
  assert.match(read('src/app/api/artists/nearby/route.ts'), /cityAliases\(withCity\)/)
  assert.match(read('src/app/api/venues/cities/route.ts'), /englishCityName\(r\.city\)/)
})

console.log(`\n${passed} passed`)
