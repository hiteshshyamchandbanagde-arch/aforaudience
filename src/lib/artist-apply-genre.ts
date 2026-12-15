// BUG-2612-005 (Hitesh QA 13 Dec 2026): "Become an Artist" accepted an empty
// genre list, so artists went live invisible to genre filters. Pure helper so
// the rule is unit-tested (scripts/artist-apply-genre.test.ts).

export const ARTIST_GENRE_REQUIRED_ERROR = 'Pick at least one genre to become an Artist.'

/** Cleans the request's `genre` (string[] from GenrePicker, or the old comma string). */
export function cleanArtistGenres(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((g: unknown): g is string => typeof g === 'string' && g.trim().length > 0)
      .map((g) => g.trim())
  }
  if (typeof raw === 'string') {
    return raw.split(',').map((g) => g.trim()).filter(Boolean)
  }
  return []
}

/** Returns the cleaned genres, or an error message when none are left. */
export function validateArtistApplyGenres(raw: unknown): { ok: true; genre: string[] } | { ok: false; error: string } {
  const genre = cleanArtistGenres(raw)
  if (genre.length === 0) return { ok: false, error: ARTIST_GENRE_REQUIRED_ERROR }
  return { ok: true, genre }
}
