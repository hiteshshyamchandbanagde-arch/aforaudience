// BUG-2612-005 (Hitesh QA 13-14 Dec 2026) - "Become an Artist" worked with no
// genre: POST /api/artists/apply accepted `genre: []`. Regression shape: on
// origin/qa src/lib/artist-apply-genre.ts does not exist and the route has no
// empty-genre 400, so this fails; on the branch it passes.
//
//   npx tsx scripts/artist-apply-genre.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cleanArtistGenres, validateArtistApplyGenres, ARTIST_GENRE_REQUIRED_ERROR } from '../src/lib/artist-apply-genre'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

test('empty / missing / blank genre lists are rejected', () => {
  for (const raw of [[], undefined, null, '', '  ,  , ', ['', '   '], [1, null, {}], 42]) {
    const r = validateArtistApplyGenres(raw)
    assert.equal(r.ok, false, JSON.stringify(raw))
    if (!r.ok) assert.equal(r.error, ARTIST_GENRE_REQUIRED_ERROR)
  }
})

test('array input is trimmed and cleaned', () => {
  assert.deepEqual(cleanArtistGenres([' Jazz ', '', 'Rock', 7]), ['Jazz', 'Rock'])
  const r = validateArtistApplyGenres(['Jazz'])
  assert.deepEqual(r, { ok: true, genre: ['Jazz'] })
})

test('legacy comma string still works', () => {
  assert.deepEqual(validateArtistApplyGenres('Jazz, Blues ,'), { ok: true, genre: ['Jazz', 'Blues'] })
})

test('apply route returns 400 when validation fails, before creating the artist', () => {
  const src = readFileSync('src/app/api/artists/apply/route.ts', 'utf8')
  const v = src.indexOf('validateArtistApplyGenres(body?.genre)')
  assert.ok(v > 0, 'route uses validateArtistApplyGenres')
  const after = src.slice(v, v + 300)
  assert.match(after, /status: 400/)
  assert.ok(v < src.indexOf('prisma.artist.create'), 'validated before create')
})

test('profile: Become an Artist disabled until a genre is picked, inline hint under GenrePicker', () => {
  const src = readFileSync('src/app/profile/page.tsx', 'utf8')
  // BUG-2612-018 B: the handler now takes an options arg, so the button
  // calls it as () => applyArtist(); the disabled rule is unchanged.
  assert.match(src, /onClick=\{\(\) => applyArtist\(\)\} disabled=\{applying === 'artist' \|\| genre\.length === 0\}/)
  const picker = src.indexOf('<GenrePicker value={genre}')
  const hint = src.indexOf('tr.profilePage.artistGenreRequiredHint')
  assert.ok(picker > 0 && hint > picker && hint - picker < 600, 'hint sits right under the picker')
})

test('artist dashboard nudges genre-less artists to Edit Profile', () => {
  const src = readFileSync('src/app/dashboard/artist/page.tsx', 'utf8')
  const at = src.indexOf('{profile.genre.length === 0 && (')
  assert.ok(at > 0)
  const block = src.slice(at, at + 1400)
  assert.match(block, /a\.addGenreTitle/)
  assert.match(block, /href="\/dashboard\/artist\/edit"/)
})

console.log(`\n${passed} passed`)
