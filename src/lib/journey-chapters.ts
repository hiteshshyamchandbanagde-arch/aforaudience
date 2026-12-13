// "My Journey" guided chapters - P1a (GEN-2612-002, 13 Dec 2026).
//
// Pure module (no Prisma): the chapter list, limits and validation shared by
// the API (src/app/api/artists/me/route.ts), the artist edit page and the
// public profile. Whole feature is behind PlatformSettings.journeyChaptersEnabled
// (default OFF); OFF = the old single `journey` text everywhere.
//
// Self-test: scripts/journey-chapters.test.ts

export const JOURNEY_CHAPTERS = [
  'roots',
  'spark',
  'firstStage',
  'struggle',
  'breakthrough',
  'today',
  'next',
] as const

export type JourneyChapterKey = (typeof JOURNEY_CHAPTERS)[number]
export type JourneyChapters = Partial<Record<JourneyChapterKey, string>>

export const JOURNEY_CHAPTER_LIMITS: Record<JourneyChapterKey, { minWords: number; maxWords: number }> =
  Object.fromEntries(JOURNEY_CHAPTERS.map((k) => [k, { minWords: 0, maxWords: 800 }])) as Record<
    JourneyChapterKey,
    { minWords: number; maxWords: number }
  >

export const JOURNEY_MAX_WORDS = 800
export const JOURNEY_TERMS_VERSION = '2026-12-13-display-v1'
export const JOURNEY_VISIBILITIES = ['PUBLIC', 'PRIVATE'] as const
export type JourneyVisibility = (typeof JOURNEY_VISIBILITIES)[number]

/** A chapter needs at least this many words to count towards publishing. */
export const JOURNEY_PUBLISH_MIN_WORDS = 50
/** ...and at least this many such chapters. */
export const JOURNEY_PUBLISH_MIN_CHAPTERS = 2
export const JOURNEY_WPM = 200

export function isJourneyChapterKey(k: string): k is JourneyChapterKey {
  return (JOURNEY_CHAPTERS as readonly string[]).includes(k)
}

export function isJourneyVisibility(v: unknown): v is JourneyVisibility {
  return typeof v === 'string' && (JOURNEY_VISIBILITIES as readonly string[]).includes(v)
}

/** Remove HTML tags (and any stray angle brackets) from plain text. */
export function stripHtml(s: string): string {
  return s
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
}

export function countWords(s: string | null | undefined): number {
  if (!s) return 0
  const t = s.trim()
  return t ? t.split(/\s+/).length : 0
}

export type NormaliseResult = {
  chapters: JourneyChapters
  /** chapter key -> error code ("TOO_LONG" | "NOT_TEXT") */
  errors: Partial<Record<JourneyChapterKey, 'TOO_LONG' | 'NOT_TEXT'>>
  ok: boolean
}

/**
 * Keep only known chapter keys, strip HTML, trim. Empty chapters are dropped.
 * Over-limit chapters are reported as a field error - never silently cut.
 * Non-object input yields an empty, ok result.
 */
export function normaliseChapters(input: unknown): NormaliseResult {
  const chapters: JourneyChapters = {}
  const errors: NormaliseResult['errors'] = {}
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const key of JOURNEY_CHAPTERS) {
      const raw = (input as Record<string, unknown>)[key]
      if (raw === undefined || raw === null) continue
      if (typeof raw !== 'string') {
        errors[key] = 'NOT_TEXT'
        continue
      }
      const text = stripHtml(raw).trim()
      if (!text) continue
      if (countWords(text) > JOURNEY_CHAPTER_LIMITS[key].maxWords) {
        errors[key] = 'TOO_LONG'
        continue
      }
      chapters[key] = text
    }
  }
  return { chapters, errors, ok: Object.keys(errors).length === 0 }
}

/** Total words across all chapters (unknown keys ignored). */
export function journeyWordCount(chapters: JourneyChapters | null | undefined): number {
  if (!chapters) return 0
  return JOURNEY_CHAPTERS.reduce((n, k) => n + countWords(chapters[k]), 0)
}

/** Reading time at 200 wpm, rounded up, minimum 1 minute. */
export function readingMinutes(chapters: JourneyChapters | null | undefined): number {
  return Math.max(1, Math.ceil(journeyWordCount(chapters) / JOURNEY_WPM))
}

/** Publishable = at least 2 chapters with at least 50 words each. */
export function isPublishable(chapters: JourneyChapters | null | undefined): boolean {
  if (!chapters) return false
  const full = JOURNEY_CHAPTERS.filter((k) => countWords(chapters[k]) >= JOURNEY_PUBLISH_MIN_WORDS)
  return full.length >= JOURNEY_PUBLISH_MIN_CHAPTERS
}

/** Read a stored JSON value back into chapters (lenient: drops anything odd). */
export function chaptersFromJson(value: unknown): JourneyChapters {
  const out: JourneyChapters = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const k of JOURNEY_CHAPTERS) {
    const v = (value as Record<string, unknown>)[k]
    if (typeof v === 'string' && v.trim()) out[k] = v
  }
  return out
}

/**
 * First-load chapters for the editor: the stored ones, else the old
 * free-text Journey prefilled into "Today" (shown, not saved until Save).
 */
export function initialChapters(init: { journeyChapters: unknown; journey: string | null | undefined }): JourneyChapters {
  const stored = chaptersFromJson(init.journeyChapters)
  if (Object.keys(stored).length > 0) return stored
  const legacy = stripHtml(init.journey ?? '').trim()
  return legacy ? { today: legacy } : {}
}

/** Whether the public profile should show the chapter view. */
export function showPublicJourney(input: {
  enabled: boolean
  visibility: string | null | undefined
  publishedAt: Date | string | null | undefined
  chapters: unknown
}): boolean {
  if (!input.enabled) return false
  if (input.visibility !== 'PUBLIC') return false
  if (!input.publishedAt) return false
  return Object.keys(chaptersFromJson(input.chapters)).length > 0
}

// ---------------------------------------------------------------------------
// PATCH /api/artists/me - the journey part of the update, as a pure function
// so the self-test can drive it without a session or DB.
// ---------------------------------------------------------------------------

export type JourneyPatchBody = {
  journeyChapters?: unknown
  journeyVisibility?: unknown
  journeyLanguage?: unknown
  publish?: unknown
  agreeTerms?: unknown
}

export type JourneyPatchData = {
  journeyChapters?: JourneyChapters
  journeyLanguage?: string
  journeyVisibility?: JourneyVisibility
  journeyUpdatedAt?: Date
  journeyPublishedAt?: Date
  journeyTermsVersion?: string
}

export type JourneyPatchResult =
  | { ok: true; data: JourneyPatchData }
  | { ok: false; status: 400; error: string; fieldErrors?: NormaliseResult['errors'] }

const JOURNEY_BODY_KEYS = ['journeyChapters', 'journeyVisibility', 'journeyLanguage', 'publish', 'agreeTerms'] as const

export function planJourneyPatch(
  body: JourneyPatchBody,
  ctx: { enabled: boolean; current: { journeyChapters: unknown; journeyPublishedAt: Date | null }; now?: Date },
): JourneyPatchResult {
  const touched = JOURNEY_BODY_KEYS.some((k) => body[k] !== undefined)
  if (!touched) return { ok: true, data: {} }
  if (!ctx.enabled) return { ok: false, status: 400, error: 'JOURNEY_DISABLED' }

  const now = ctx.now ?? new Date()
  const data: JourneyPatchData = {}
  let chapters = chaptersFromJson(ctx.current.journeyChapters)

  if (body.journeyChapters !== undefined) {
    const n = normaliseChapters(body.journeyChapters)
    if (!n.ok) return { ok: false, status: 400, error: 'JOURNEY_INVALID', fieldErrors: n.errors }
    chapters = n.chapters
    data.journeyChapters = n.chapters
    data.journeyUpdatedAt = now
  }
  if (body.journeyLanguage !== undefined) {
    if (typeof body.journeyLanguage !== 'string' || !/^[a-z]{2}$/.test(body.journeyLanguage)) {
      return { ok: false, status: 400, error: 'JOURNEY_LANGUAGE_INVALID' }
    }
    data.journeyLanguage = body.journeyLanguage
  }
  if (body.journeyVisibility !== undefined) {
    if (!isJourneyVisibility(body.journeyVisibility)) {
      return { ok: false, status: 400, error: 'JOURNEY_VISIBILITY_INVALID' }
    }
    data.journeyVisibility = body.journeyVisibility
  }
  if (body.publish !== undefined) {
    if (typeof body.publish !== 'boolean') return { ok: false, status: 400, error: 'JOURNEY_PUBLISH_INVALID' }
    if (body.publish) {
      if (body.agreeTerms !== true) return { ok: false, status: 400, error: 'JOURNEY_TERMS_REQUIRED' }
      if (!isPublishable(chapters)) return { ok: false, status: 400, error: 'JOURNEY_NOT_PUBLISHABLE' }
      if (!ctx.current.journeyPublishedAt) data.journeyPublishedAt = now
      data.journeyTermsVersion = JOURNEY_TERMS_VERSION
      if (data.journeyVisibility === undefined) data.journeyVisibility = 'PUBLIC'
    } else {
      // Unpublish = hide it (visibility PRIVATE); the text stays saved.
      data.journeyVisibility = 'PRIVATE'
    }
  }
  return { ok: true, data }
}
