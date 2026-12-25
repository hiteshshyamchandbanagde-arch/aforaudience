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
import { IN_SHORT_LINES, inShort, inShortFeeNote, paymentsLine, showChangeLines, refundPolicyText, ticketLines, whoPaysLines } from '../src/lib/refund-policy-page'
import { REFUND_FULL_MIN_DAYS } from '../src/lib/refund-rule'
import { FAQ_SECTIONS } from '../src/lib/faq-content'
import { SITE_KNOWLEDGE } from '../src/lib/site-knowledge'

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

// ---------------------------------------------------------------------------
// Item 4 - no old day number (14 / 15), "50%" or "as agreed" in the refund
// texts of any dictionary or page.
// ---------------------------------------------------------------------------
const OLD_DAYS = /(^|[^0-9])1[45]([^0-9]|$)|१[४५]|১[৪৫]|૧[૪૫]|೧[೪೫]|౧[౪౫]|൧[൪൫]|௧[௪௫]/
const OLD_RULE = /50 ?%|as agreed|as you both agree|as you agree/i
const REFUND_KEY = /refund|cancel|withdraw|payback|policy|faqA4/i

function strings(node: unknown, path: string, out: [string, string][]) {
  if (typeof node === 'string') out.push([path, node])
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) strings(v, path ? `${path}.${k}` : k, out)
}

test('no dictionary refund text states 14 / 15 days, 50% or "as agreed" (12 languages)', () => {
  const bad: string[] = []
  for (const [lang, d] of Object.entries(dictionaries)) {
    const all: [string, string][] = []
    strings(d, '', all)
    for (const [path, value] of all) {
      if (!REFUND_KEY.test(path)) continue
      // "Wait 15 more minutes" style door texts are about minutes, not the refund rule.
      if (OLD_DAYS.test(value) && !/minut|मिनट|मिनिट|মিনিট|મિનિટ|நிமிட|నిమిష|ನಿಮಿಷ|മിനിറ്റ/i.test(value)) bad.push(`${lang} ${path}: ${value}`)
      if (OLD_RULE.test(value)) bad.push(`${lang} ${path}: ${value}`)
    }
  }
  assert.deepEqual(bad, [])
})

test('the removed old-rule keys are gone from every dictionary', () => {
  const gone = ['refund14PlusTemplate', 'refund50PercentTemplate', 'cancelSheetRule14Plus', 'cancelSheetRule50', 'refundTermLine', 'cancelOutcomeAsAgreed', 'paidOnlineAgreeRefund']
  for (const [lang, d] of Object.entries(dictionaries)) {
    const all: [string, string][] = []
    strings(d, '', all)
    for (const [path] of all) for (const k of gone) assert.ok(!path.endsWith(`.${k}`), `${lang} still has ${path}`)
  }
})

const FLAGS = [
  { online: false, audienceUpi: false },
  { online: true, audienceUpi: false },
  { online: false, audienceUpi: true },
  { online: true, audienceUpi: true },
]

test('/refund-policy text: the 7-day rule, never 14 / 15, 50% or "as agreed", for every flag mix', () => {
  for (const f of FLAGS) {
    const text = refundPolicyText(f).join('\n')
    assert.ok(!OLD_DAYS.test(text), `old day number (${JSON.stringify(f)})`)
    assert.ok(!OLD_RULE.test(text), `old rule (${JSON.stringify(f)})`)
    assert.ok(text.includes(`You cancel ${REFUND_FULL_MIN_DAYS} days or more before the show: you get your money back.`))
    assert.ok(text.includes('The other side cancels: you get everything back.'))
  }
})

test('/refund-policy never names a payment type that is off', () => {
  const off = { online: false, audienceUpi: false }
  assert.match(paymentsLine(off), /charges no fee and processes no payments/)
  assert.ok(!ticketLines(off).some((l) => /online|UPI to the organiser/.test(l)))
  assert.ok(!whoPaysLines(off).some((l) => /^Online/.test(l)))
  assert.ok(!inShort(off).some((l) => /fee/.test(l)), 'no fee sentence while no fee can be charged')
  const on = { online: true, audienceUpi: true }
  assert.doesNotMatch(paymentsLine(on), /processes no payments|charges no fee/)
  assert.ok(ticketLines(on).some((l) => l.startsWith('Paid online:')))
  assert.ok(ticketLines(on).some((l) => l.startsWith('Paid by UPI to the organiser:')))
  assert.ok(whoPaysLines(on).includes('Online: started automatically, usually 5 to 7 working days.'))
  assert.ok(inShort(on).includes('Tickets: if you cancel, the AforAudience fee is not refunded.'))
  assert.equal(inShortFeeNote(off), null)
  // Only UPI on: still no online claim.
  assert.doesNotMatch(paymentsLine({ online: false, audienceUpi: true }), /online/i)
})

// Batch 4 D item 1 (owner: ok, 25 Dec 2026): the "In short" box is short
// lines, the case first. Fails on origin/qa (one block of sentences, no
// IN_SHORT_LINES); passes on the branch.
test('/refund-policy "In short": three short lines, the fee note only when online', () => {
  assert.deepEqual(
    IN_SHORT_LINES.map((l) => `${l.lead} ${l.text}`),
    [
      `You cancel ${REFUND_FULL_MIN_DAYS} days or more before the show: you get your money back.`,
      'You cancel later: no refund.',
      'The other side cancels: you get everything back.',
    ],
  )
  for (const l of IN_SHORT_LINES) assert.ok(l.lead.endsWith(':'), l.lead)
  assert.deepEqual(inShort({ online: false, audienceUpi: true }), IN_SHORT_LINES.map((l) => `${l.lead} ${l.text}`))
  assert.equal(inShortFeeNote({ online: true, audienceUpi: false }), 'Tickets: if you cancel, the AforAudience fee is not refunded.')
  const page = readFileSync('src/app/refund-policy/page.tsx', 'utf8')
  assert.match(page, /<strong>\{l\.lead\}<\/strong> \{l\.text\}/)
  assert.match(page, /IN_SHORT_NOTE/)
})

// Batch 4 D item 2 (25 Dec 2026): section 2 in plain words, the same in the
// FAQ, the terms and the chat assistant; nobody says "30 minutes" for a moved
// show any more (the rule is MORE than 45). The pay-at-the-door release is
// 30 minutes and stays. Fails on origin/qa (old section 2, FAQ "moves by 30
// minutes"); passes on the branch.
const SECTION2_CANCELLED = 'If the show is cancelled, you get everything back, including the AforAudience fee.'
const SECTION2_CHANGED =
  'If the date, venue or city changes, or the show starts more than 45 minutes later, you choose: keep your booking, or cancel and get everything back. You can cancel until 24 hours before the new start. If the change comes in the last 48 hours, you can cancel until the show starts. If you do nothing, your booking stays. This is the same for artists in the lineup.'
const unbold = (x: string) => x.replace(/\*\*/g, '')
const flat = (x: string) => x.replace(/<[^>]+>/g, '').replace(/\{" "\}/g, ' ').replace(/\s+/g, ' ')

test('section 2: the plain text, the fee named only when online', () => {
  assert.deepEqual(showChangeLines({ online: true, audienceUpi: true }), [SECTION2_CANCELLED, SECTION2_CHANGED])
  assert.deepEqual(showChangeLines({ online: false, audienceUpi: false }), ['If the show is cancelled, you get everything back.', SECTION2_CHANGED])
})

test('FAQ, terms and chat assistant carry the section-2 text; no "30 minutes" for a moved show', () => {
  const faq = FAQ_SECTIONS.flatMap((sec) => sec.items).find((i) => i.id === 'booking-event-changed')!
  const faqText = unbold(faq.a.join(' '))
  assert.ok(faqText.includes(SECTION2_CANCELLED), 'faq cancelled')
  assert.ok(faqText.includes(SECTION2_CHANGED), 'faq changed')
  const terms = flat(readFileSync('src/app/terms/page.tsx', 'utf8'))
  assert.ok(terms.includes(SECTION2_CANCELLED), 'terms cancelled')
  assert.ok(terms.includes(SECTION2_CHANGED), 'terms changed')
  const kb = JSON.stringify(SITE_KNOWLEDGE)
  assert.ok(kb.includes(SECTION2_CHANGED), 'chat knowledge')
  const MOVE_30 = /(moves?|changes?|later|earlier)[^.]{0,40}30 ?min|30 ?min[^.]{0,40}(move|change)/i
  for (const [name, text] of [['faq', JSON.stringify(FAQ_SECTIONS)], ['terms', terms], ['chat', kb]] as const) {
    assert.doesNotMatch(text, MOVE_30, name)
  }
})

test('terms, FAQ and the chat assistant state no old rule', () => {
  const terms = readFileSync('src/app/terms/page.tsx', 'utf8')
  assert.ok(!OLD_RULE.test(terms), 'terms')
  const faq = JSON.stringify(FAQ_SECTIONS)
  assert.ok(!OLD_RULE.test(faq), 'faq')
  assert.doesNotMatch(faq, /Each organiser sets the cancellation rules/)
  const kb = JSON.stringify(SITE_KNOWLEDGE)
  assert.ok(!OLD_RULE.test(kb), 'chat knowledge')
  assert.doesNotMatch(kb, /still being finalized/)
  assert.match(kb, /7 days or more before the show, you get a full refund/)
})

if (failed) {
  console.error(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
