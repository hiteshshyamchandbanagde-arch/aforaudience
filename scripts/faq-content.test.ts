// GEN-2612-009 - self-tests for the FAQ content model (src/lib/faq-content.ts)
// and the FAQ / INSTALL_PROMPT flags.
//   npx tsx scripts/faq-content.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FAQ_LINKS, FAQ_SECTIONS, FAQ_SECTION_IDS, parseFaqInline, sectionForHash } from '../src/lib/faq-content'
import { isFlagOn } from '../src/lib/feature-flags'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('sections follow the approved doc order and anchors', () => {
  assert.deepEqual(FAQ_SECTIONS.map((s) => s.id), [...FAQ_SECTION_IDS])
  assert.deepEqual(FAQ_SECTION_IDS, ['alerts', 'booking', 'artists', 'organisers', 'login', 'contact'])
})

test('every question and section id is unique (anchors must not collide)', () => {
  const ids = [...FAQ_SECTIONS.map((s) => s.id), ...FAQ_SECTIONS.flatMap((s) => s.items.map((i) => i.id))]
  assert.equal(new Set(ids).size, ids.length)
})

test('every question text appears verbatim in docs/copy/faq-v1.md', () => {
  const doc = readFileSync('docs/copy/faq-v1.md', 'utf8')
  for (const s of FAQ_SECTIONS) {
    assert.ok(doc.includes(`## ${s.title}`), `section ${s.title}`)
    for (const it of s.items) assert.ok(doc.includes(`**${it.q}**`), `question ${it.q}`)
  }
})

test('section counts match the doc', () => {
  // B4 part 2 (23 Dec): booking +1 (date, time, city or venue changed).
  assert.deepEqual(FAQ_SECTIONS.map((s) => s.items.length), [3, 6, 4, 3, 3, 0])
  assert.ok(FAQ_SECTIONS.find((s) => s.id === 'contact')?.body?.length)
})

test('the iPhone answer has the four numbered steps', () => {
  const it = FAQ_SECTIONS[0].items.find((i) => i.id === 'alerts-iphone')!
  const steps = it.a.find((b) => typeof b !== 'string')
  assert.ok(steps && typeof steps !== 'string')
  assert.equal(steps.steps.length, 4)
})

test('the commission answer stays "0% commission" (fact check: report only)', () => {
  const it = FAQ_SECTIONS.find((s) => s.id === 'artists')!.items.find((i) => i.id === 'artists-commission')!
  assert.equal(it.a[0], 'No. Artists pay **0% commission**.')
})

test('no [?] fact-check markers leak into the copy', () => {
  assert.ok(!JSON.stringify(FAQ_SECTIONS).includes('[?]'))
  assert.ok(!JSON.stringify(FAQ_SECTIONS).includes('CC:'))
})

test('parseFaqInline splits bold and internal links', () => {
  assert.deepEqual(parseFaqInline('Tap **Install** now'), [
    { kind: 'text', text: 'Tap ' },
    { kind: 'bold', text: 'Install' },
    { kind: 'text', text: ' now' },
  ])
  assert.deepEqual(parseFaqInline('See [Contact](/contact).'), [
    { kind: 'text', text: 'See ' },
    { kind: 'link', text: 'Contact', href: '/contact' },
    { kind: 'text', text: '.' },
  ])
  assert.deepEqual(parseFaqInline('plain'), [{ kind: 'text', text: 'plain' }])
  assert.deepEqual(parseFaqInline(''), [])
})

test('parseFaqInline never makes an external link', () => {
  const runs = parseFaqInline('[x](https://evil.example)')
  assert.ok(runs.every((r) => r.kind !== 'link'))
})

test('every link in the copy is internal and points at a real page', () => {
  const hrefs = FAQ_SECTIONS.flatMap((s) => [...(s.body ?? []), ...s.items.flatMap((i) => i.a)])
    .flatMap((b) => (typeof b === 'string' ? [b] : b.steps))
    .flatMap((t) => parseFaqInline(t))
    .flatMap((r) => (r.kind === 'link' ? [r.href] : []))
  assert.deepEqual(hrefs.sort(), ['/contact', '/refund-policy'])
})

test('sectionForHash: section ids, question ids, case, junk', () => {
  assert.equal(sectionForHash('#alerts'), 'alerts')
  assert.equal(sectionForHash('login'), 'login')
  assert.equal(sectionForHash('#LOGIN'), 'login')
  assert.equal(sectionForHash('#alerts-iphone'), 'alerts')
  assert.equal(sectionForHash('#organisers-deadline'), 'organisers')
  assert.equal(sectionForHash('#nope'), null)
  assert.equal(sectionForHash(''), null)
  assert.equal(sectionForHash('#'), null)
  assert.equal(sectionForHash(null), null)
  assert.equal(sectionForHash(undefined), null)
})

test('entry-point links target existing sections', () => {
  for (const href of Object.values(FAQ_LINKS)) {
    assert.match(href, /^\/help\/#/)
    assert.ok(sectionForHash(href.split('#')[1]), href)
  }
})

test('FAQ and INSTALL_PROMPT flags are OFF by default, ON only for "1"', () => {
  for (const f of ['FAQ', 'INSTALL_PROMPT'] as const) {
    assert.equal(isFlagOn(f, {}), false)
    assert.equal(isFlagOn(f, { [`FLAG_${f}`]: 'true' }), false)
    assert.equal(isFlagOn(f, { [`FLAG_${f}`]: '1' }), true)
  }
})

console.log(`\n${passed} passed`)
