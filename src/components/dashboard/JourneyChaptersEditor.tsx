'use client'

// My Journey guided chapters P1a (GEN-2612-002, 13 Dec) - the artist's
// editor, shown on /dashboard/artist/edit only while the admin switch
// PlatformSettings.journeyChaptersEnabled is ON (OFF = the old single
// Journey textarea, unchanged). Saves straight to PATCH /api/artists/me
// with only the journey fields; rules live in src/lib/journey-chapters.ts.
// Copy: journeyChaptersEn (English for every locale until P1b).

import { useMemo, useState } from 'react'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/Toast'
import { journeyChaptersEn } from '@/lib/i18n/dictionaries/en'
import {
  JOURNEY_CHAPTERS,
  JOURNEY_MAX_WORDS,
  JOURNEY_PUBLISH_MIN_CHAPTERS,
  JOURNEY_PUBLISH_MIN_WORDS,
  chaptersFromJson,
  countWords,
  isPublishable,
  type JourneyChapterKey,
  type JourneyChapters,
  type JourneyVisibility,
} from '@/lib/journey-chapters'

const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))

const cardStyle = {
  background: 'var(--afa-surface-page)',
  border: '1px solid var(--afa-tint-08)',
  borderRadius: 'var(--afa-radius-md)',
  padding: 'var(--afa-space-4)',
  marginBottom: 'var(--afa-space-3)',
}

const textareaStyle = {
  width: '100%',
  padding: 'var(--afa-space-10px) var(--afa-space-3)',
  borderRadius: 'var(--afa-radius-sm)',
  border: '1px solid var(--afa-border-resting)',
  background: 'var(--afa-surface-raised)',
  fontSize: 'var(--afa-text-body)',
  color: 'var(--afa-text-primary)',
  resize: 'vertical' as const,
}

export type JourneyEditorInitial = {
  journeyChapters: unknown
  journeyVisibility: string | null
  journeyPublishedAt: string | null
  /** The old free-text Journey - prefilled into "Today" once if there are no chapters. */
  journey: string | null
}

/** First-load chapters: stored ones, else the old Journey text in Today (not saved). */
export function initialChapters(init: Pick<JourneyEditorInitial, 'journeyChapters' | 'journey'>): JourneyChapters {
  const stored = chaptersFromJson(init.journeyChapters)
  if (Object.keys(stored).length > 0) return stored
  const legacy = (init.journey ?? '').trim()
  return legacy ? { today: legacy } : {}
}

export default function JourneyChaptersEditor({ initial }: { initial: JourneyEditorInitial }) {
  const c = journeyChaptersEn
  const { showToast } = useToast()
  const [chapters, setChapters] = useState<JourneyChapters>(() => initialChapters(initial))
  const [visibility, setVisibility] = useState<JourneyVisibility>(initial.journeyVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC')
  const [publishedAt, setPublishedAt] = useState<string | null>(initial.journeyPublishedAt)
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState<null | 'draft' | 'publish'>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<JourneyChapterKey, string>>>({})

  const overLimit = useMemo(() => JOURNEY_CHAPTERS.some((k) => countWords(chapters[k]) > JOURNEY_MAX_WORDS), [chapters])
  const publishable = isPublishable(chapters) && !overLimit

  const send = async (mode: 'draft' | 'publish') => {
    setBusy(mode)
    setFieldErrors({})
    try {
      const body: Record<string, unknown> = { journeyChapters: chapters, journeyVisibility: visibility, journeyLanguage: 'en' }
      if (mode === 'publish') {
        body.publish = true
        body.agreeTerms = agree
      }
      const res = await fetch('/api/artists/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors)
        throw new Error(c.saveFailed)
      }
      setChapters(chaptersFromJson(data.journeyChapters))
      setVisibility(data.journeyVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC')
      setPublishedAt(data.journeyPublishedAt ?? null)
      showToast(mode === 'publish' ? c.published : c.saved, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : c.saveFailed, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div data-afa-journey-editor style={{ marginBottom: 'var(--afa-space-18px)' }}>
      <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-subtitle)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6px)' }}>
        {c.sectionTitle}
      </h3>
      <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-3)' }}>
        {c.sectionHelp}{' '}
        <strong data-afa-journey-status>{publishedAt && visibility === 'PUBLIC' ? c.statusPublished : c.statusDraft}</strong>
      </p>

      {JOURNEY_CHAPTERS.map((key) => {
        const meta = c.chapters[key]
        const n = countWords(chapters[key])
        const tooLong = n > JOURNEY_MAX_WORDS || fieldErrors[key] === 'TOO_LONG'
        const id = `journey-${key}`
        return (
          <div key={key} data-afa-journey-chapter={key} style={cardStyle}>
            <label htmlFor={id} style={{ display: 'block', fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)' }}>
              {meta.title}
            </label>
            <p style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-2)' }}>{meta.prompt}</p>
            <textarea
              id={id}
              value={chapters[key] ?? ''}
              onChange={(e) => setChapters((prev) => ({ ...prev, [key]: e.target.value }))}
              rows={4}
              aria-invalid={tooLong || undefined}
              style={textareaStyle}
            />
            <p
              data-afa-journey-count
              style={{ fontSize: 'var(--afa-text-micro)', textAlign: 'right', color: tooLong ? 'var(--afa-error-bright)' : 'var(--afa-text-secondary)' }}
            >
              {fill(c.wordCount, { n, max: JOURNEY_MAX_WORDS })}
              {tooLong && <> · {fill(c.tooLong, { max: JOURNEY_MAX_WORDS })}</>}
            </p>
          </div>
        )
      })}

      <div role="group" aria-label={c.visibilityLabel} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--afa-space-2)', marginBottom: 'var(--afa-space-3)' }}>
        <span style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>{c.visibilityLabel}</span>
        <Button variant="toggle-pill" selected={visibility === 'PUBLIC'} onClick={() => setVisibility('PUBLIC')} data-afa-journey-visibility="PUBLIC">
          {c.visibilityPublic}
        </Button>
        <Button variant="toggle-pill" selected={visibility === 'PRIVATE'} onClick={() => setVisibility('PRIVATE')} data-afa-journey-visibility="PRIVATE">
          {c.visibilityPrivate}
        </Button>
      </div>

      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-3)', cursor: 'pointer' }}>
        <input type="checkbox" data-afa-journey-agree checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 18, height: 18, flexShrink: 0, cursor: 'pointer' }} />
        <span style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>{c.agreeTerms}</span>
      </label>

      {!publishable && (
        <p data-afa-journey-publish-hint style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-2)' }}>
          {fill(c.publishHint, { words: JOURNEY_PUBLISH_MIN_WORDS, chapters: JOURNEY_PUBLISH_MIN_CHAPTERS })}
        </p>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
        <Button variant="outline" size="md" fullWidth={false} onClick={() => send('draft')} disabled={busy !== null || overLimit} data-afa-journey-save>
          {busy === 'draft' ? c.saving : c.saveDraft}
        </Button>
        <Button variant="solid" size="md" fullWidth={false} onClick={() => send('publish')} disabled={busy !== null || !publishable || !agree} data-afa-journey-publish>
          {busy === 'publish' ? c.saving : c.publish}
        </Button>
      </div>
    </div>
  )
}
