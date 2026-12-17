// 30 Nov walkthrough follow-up - after a +1 / supporter booking the
// "You're going" screen said "supporting {event title}'s show". It must name
// the artist the booking supports, then the organiser, and only say
// "supporting the show at {event}" when neither exists. Regression shape:
// on origin/qa src/lib/contribution-line.ts and the dictionary keys do not
// exist and the component hardcodes "{artistName}'s show", so this fails;
// on the branch it passes.
//
//   npx tsx scripts/contribution-line.test.ts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import en from '../src/lib/i18n/dictionaries/en'
import { contributionLine, resolveSupportedArtistName } from '../src/lib/contribution-line'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const copy = en.checkoutPage
const u = (displayName: string | null, name: string) => ({ displayName, name })

test('names the artist when there is one', () => {
  const line = contributionLine(copy, 12, { artistName: 'Hrithik', organiserName: 'Omkar Events', eventTitle: 'Solo Stand-up Showcase' })
  assert.equal(line, "You're one of 12 people supporting Hrithik's show — every seat helps decide if this show happens.")
})

test('falls back to the organiser, never the event title', () => {
  const line = contributionLine(copy, 3, { artistName: null, organiserName: 'Omkar Events', eventTitle: 'Solo Stand-up Showcase' })
  assert.match(line, /supporting Omkar Events's show/)
  assert.ok(!line.includes('Solo Stand-up Showcase'))
})

test('blank names count as missing', () => {
  const line = contributionLine(copy, 3, { artistName: '  ', organiserName: '', eventTitle: 'Open Mic Night' })
  assert.equal(line, "You're one of 3 people supporting the show at Open Mic Night — every seat helps decide if this show happens.")
})

test("only with neither, 'the show at {event}' - not '{event}'s show'", () => {
  const line = contributionLine(copy, 1, { eventTitle: 'Open Mic Night' })
  assert.match(line, /supporting the show at Open Mic Night/)
  assert.ok(!line.includes("Open Mic Night's"))
})

test('the +1 artist wins over the headliner', () => {
  const lineup = [{ artist: { user: u('Headliner', 'h') } }]
  assert.equal(resolveSupportedArtistName([u(null, 'Plus One Artist')], lineup), 'Plus One Artist')
  assert.equal(resolveSupportedArtistName([], lineup), 'Headliner')
  assert.equal(resolveSupportedArtistName([u(null, 'x')], []), 'x')
  assert.equal(resolveSupportedArtistName([], []), null)
  assert.equal(resolveSupportedArtistName([u('', '')], [{ artist: { user: u(null, 'Raw Name') } }]), 'Raw Name')
})

test('every locale has both lines with their placeholders', () => {
  const dir = 'src/lib/i18n/dictionaries'
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = readFileSync(`${dir}/${f}`, 'utf8')
    const a = src.match(/\n\s*contributionLine: "([^"]*)"/)
    const b = src.match(/\n\s*contributionLineAtEvent: "([^"]*)"/)
    assert.ok(a && a[1].includes('{count}') && a[1].includes('{name}'), `${f} contributionLine`)
    assert.ok(b && b[1].includes('{count}') && b[1].includes('{event}'), `${f} contributionLineAtEvent`)
  }
})

test('the You\'re going screen uses the helper, not a hardcoded "{artistName}\'s show"', () => {
  const src = readFileSync('src/components/ContributionMoment.tsx', 'utf8')
  assert.ok(!src.includes('{artistName}&rsquo;s show'))
  assert.match(src, /contributionLine\(tr\.checkoutPage, supporterCount, \{ artistName, organiserName, eventTitle \}\)/)
  const api = readFileSync('src/app/api/bookings/[id]/route.ts', 'utf8')
  assert.match(api, /resolveSupportedArtistName\(/)
  assert.match(api, /organiserName/)
})

console.log(`\n${passed} passed`)
