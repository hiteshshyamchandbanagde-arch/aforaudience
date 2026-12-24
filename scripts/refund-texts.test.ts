// One 7-day refund rule, part B - the refund texts.
//
// Item 0: the pay-back day is read by BOTH sides (the one who pays back and
// the one who receives), so it is worded "Due back by {date}" (not the
// imperative "Pay back by") in cards, popups and pushes, in all 12 languages.
// Regression shape: on origin/qa the dictionaries have no refundRule block
// (and part A said "Pay back by"), so this fails; on the branch it passes.
//
//   npx tsx scripts/refund-texts.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'
import hi from '../src/lib/i18n/dictionaries/hi'
import mr from '../src/lib/i18n/dictionaries/mr'
import te from '../src/lib/i18n/dictionaries/te'
import ta from '../src/lib/i18n/dictionaries/ta'
import kn from '../src/lib/i18n/dictionaries/kn'
import ml from '../src/lib/i18n/dictionaries/ml'
import gu from '../src/lib/i18n/dictionaries/gu'
import bn from '../src/lib/i18n/dictionaries/bn'
import de from '../src/lib/i18n/dictionaries/de'
import fr from '../src/lib/i18n/dictionaries/fr'
import es from '../src/lib/i18n/dictionaries/es'
import { directPayCancelledPush } from '../src/lib/direct-pay-honesty'
import { performanceCancelledPushBody } from '../src/lib/performance-direct-pay'

const dictionaries = { en, hi, mr, te, ta, kn, ml, gu, bn, de, fr, es }

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok - ${name}`)
  } catch (err) {
    failed++
    console.error(`not ok - ${name}`)
    console.error(err)
  }
}

// Part A's imperative wording, per language: none may come back.
const OLD_PAY_BACK = [
  'Pay back by', 'तक लौटाएँ', 'पर्यंत परत करा', 'ফেরত দিন', 'પાછા ચૂકવો', 'திருப்பிச் செலுத்துங்கள்',
  'తిరిగి చెల్లించండి', 'ಒಳಗೆ ಹಿಂತಿರುಗಿಸಿ', 'തിരികെ നൽകുക', 'Zurückzahlen bis', 'Devolver antes', 'À rembourser',
]

test('12 dictionaries each word the pay-back day for both sides, with {date}', () => {
  const langs = Object.keys(dictionaries)
  assert.equal(langs.length, 12)
  for (const lang of langs) {
    const line = (dictionaries as Record<string, { refundRule: { payBackBy: string } }>)[lang].refundRule.payBackBy
    assert.ok(line.includes('{date}'), `${lang}: no {date}`)
    for (const old of OLD_PAY_BACK) assert.ok(!line.includes(old), `${lang}: still "${old}"`)
  }
  assert.equal(dictionaries.en.refundRule.payBackBy, 'Due back by {date}')
})

test('venue cancel push says "Due back by", never "Pay back by"', () => {
  const p = directPayCancelledPush('Test Hall', 4500, 'DUE', '3 Jan 2027')
  assert.match(p.body, /₹4,500 advance comes back in full\. Due back by 3 Jan 2027\.$/)
  assert.doesNotMatch(p.body, /Pay back/i)
})

test('artist slot cancel push says "Due back by", never "Pay back by"', () => {
  const b = performanceCancelledPushBody('Open Mic', 200, 'DUE', '3 Jan 2027')
  assert.match(b, /Due back by 3 Jan 2027\.$/)
  assert.doesNotMatch(b, /Pay back/i)
})

test('no "Pay back by" left in src', () => {
  const files = ['src/lib/direct-pay-honesty.ts', 'src/lib/performance-direct-pay.ts', 'src/components/dashboard/DirectPayBookings.tsx', 'src/components/dashboard/PerformanceDirectPay.tsx', 'src/components/dashboard/performance-cancel-outcome.tsx']
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /Pay back by/, f)
})

if (failed) {
  console.error(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
