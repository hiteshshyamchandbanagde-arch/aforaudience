// 30 Nov walkthrough follow-up - #796 (8 Dec) reworded these English strings
// but left the other 11 locales on the old meaning: the venue page's
// "Price Range" (now "Ticket Price"), the artist gig card's "You earn" /
// "You pay ... to perform", and the organiser's +1 hint, which no longer
// says the +1 is "included in the artist's spot fee". Regression shape: on
// origin/qa every locale still has the values recorded in STALE below and
// its two +1 hints differ, so this fails; on the branch it passes.
//
//   npx tsx scripts/walkthrough-locale-followups.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

/** The values each locale had on origin/qa before this fix. */
const STALE: Record<string, Record<'compPaid' | 'compBuyIn' | 'priceRange', string>> = {
  "hi": {
    "compPaid": "आपको मिलेगा: {amount}",
    "compBuyIn": "Buy-in ज़रूरी: {amount}",
    "priceRange": "क़ीमत की सीमा"
  },
  "mr": {
    "compPaid": "तुम्हाला मिळतील: {amount}",
    "compBuyIn": "Buy-in भरावे लागेल: {amount}",
    "priceRange": "किमतीची श्रेणी"
  },
  "bn": {
    "compPaid": "আপনি পাবেন: {amount}",
    "compBuyIn": "বাই-ইন প্রয়োজন: {amount}",
    "priceRange": "দামের পরিসর"
  },
  "gu": {
    "compPaid": "તમને મળશે: {amount}",
    "compBuyIn": "બાય-ઇન જરૂરી: {amount}",
    "priceRange": "કિંમતની શ્રેણી"
  },
  "ta": {
    "compPaid": "உங்களுக்கு ஊதியம்: {amount}",
    "compBuyIn": "பை-இன் தேவை: {amount}",
    "priceRange": "விலை வரம்பு"
  },
  "te": {
    "compPaid": "మీకు చెల్లింపు: {amount}",
    "compBuyIn": "బై-ఇన్ అవసరం: {amount}",
    "priceRange": "ధరల శ్రేణి"
  },
  "kn": {
    "compPaid": "ನಿಮಗೆ ಪಾವತಿ: {amount}",
    "compBuyIn": "ಬೈ-ಇನ್ ಅಗತ್ಯ: {amount}",
    "priceRange": "ಬೆಲೆ ಶ್ರೇಣಿ"
  },
  "ml": {
    "compPaid": "നിങ്ങൾക്ക് ലഭിക്കുന്നത്: {amount}",
    "compBuyIn": "ബൈ-ഇൻ ആവശ്യമാണ്: {amount}",
    "priceRange": "വില പരിധി"
  },
  "de": {
    "compPaid": "Deine Gage: {amount}",
    "compBuyIn": "Teilnahmegebühr: {amount}",
    "priceRange": "Preisspanne"
  },
  "es": {
    "compPaid": "Te pagan: {amount}",
    "compBuyIn": "Cuota de participación: {amount}",
    "priceRange": "Rango de precios"
  },
  "fr": {
    "compPaid": "Votre cachet : {amount}",
    "compBuyIn": "Participation requise : {amount}",
    "priceRange": "Fourchette de prix"
  }
}

const read = (l: string) => readFileSync(`src/lib/i18n/dictionaries/${l}.ts`, 'utf8')
const one = (src: string, re: RegExp, what: string) => {
  const m = src.match(re)
  assert.ok(m, what)
  return m[1]
}

for (const l of Object.keys(STALE)) {
  test(`${l}: #796 keys translated with the new meaning`, () => {
    const src = read(l)
    const v = {
      compPaid: one(src, /\n    compPaid: "([^"]*)"/, `${l} compPaid`),
      compBuyIn: one(src, /\n    compBuyIn: "([^"]*)"/, `${l} compBuyIn`),
      priceRange: one(src, /\n      priceRange: "([^"]*)"/, `${l} priceRange`),
    }
    for (const k of ['compPaid', 'compBuyIn', 'priceRange'] as const) {
      assert.notEqual(v[k], STALE[l][k], `${l}.${k} still the old wording`)
    }
    assert.ok(v.compPaid.includes('{amount}'), `${l} compPaid keeps {amount}`)
    assert.ok(v.compBuyIn.includes('{amount}'), `${l} compBuyIn keeps {amount}`)
    const hints = [...src.matchAll(/\n      plusOnesHint: "([^"]*)"/g)].map((m) => m[1])
    assert.equal(hints.length, 2, `${l} has two +1 hints`)
    // English uses one sentence for both forms; the old ones differed.
    assert.equal(hints[0], hints[1], `${l} +1 hints match (old spot-fee wording gone)`)
  })
}

test('English is the reference these follow', () => {
  const src = read('en')
  assert.match(src, /\n    compPaid: "You earn \{amount\}"/)
  assert.match(src, /\n      priceRange: "Ticket Price"/)
})

console.log(`\n${passed} passed`)
