// B5 FIX-2 - the organiser's application card showed the artist's stored
// art form ("Poetry") in English in every language. A preset art form that
// has a translated label (the event-type labels: Poetry, Stand-up Comedy,
// Theatre / Drama) is shown in the UI language; a free-typed art form, or a
// preset with no translated label yet, keeps the artist's own text.
import type { Dictionary } from '@/lib/i18n/translate'

const PRESET_TO_EVENT_TYPE: Record<string, keyof Dictionary['eventTypes']> = {
  'Poetry': 'POETRY',
  'Stand-up Comedy': 'STAND_UP',
  'Theatre / Drama': 'THEATER',
}

/** One art form in the UI language; English keeps the artist's preset wording. */
export function artFormLabel(genre: string, locale: string, eventTypes: Dictionary['eventTypes']): string {
  if (locale === 'en') return genre
  const key = PRESET_TO_EVENT_TYPE[genre.trim()]
  return key ? eventTypes[key] : genre
}

/** The card's art-form line: the first two, translated where a label exists. */
export function artFormLine(genres: string[] | undefined, locale: string, eventTypes: Dictionary['eventTypes']): string {
  return (genres ?? []).filter((g) => g.trim()).slice(0, 2).map((g) => artFormLabel(g, locale, eventTypes)).join(' · ')
}
