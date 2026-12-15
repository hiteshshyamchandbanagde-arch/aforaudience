'use client'

// My Journey guided chapters P1a (GEN-2612-002, 13 Dec) - the artist's
// editor, shown on /dashboard/artist/edit only while the admin switch
// PlatformSettings.journeyChaptersEnabled is ON (OFF = the old single
// Journey textarea, unchanged). Saves straight to PATCH /api/artists/me
// with only the journey fields; rules live in src/lib/journey-chapters.ts.
// Copy: journeyChaptersEn (English for every locale until P1b).

import { useImperativeHandle, useMemo, useState, type Ref } from 'react'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/Toast'
import { journeyChaptersEn } from '@/lib/i18n/dictionaries/en'
import {
  JOURNEY_CHAPTERS,
  JOURNEY_MAX_WORDS,
  JOURNEY_PUBLISH_MIN_CHAPTERS,
  JOURNEY_PUBLISH_MIN_WORDS,
  JOURNEY_TERMS_VERSION,
  chaptersFromJson,
  countWords,
  initialChapters,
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
  /** BUG-2612-016 - the terms version the artist last agreed to (null = never). */
  journeyTermsVersion?: string | null
  /** The old free-text Journey - prefilled into "Today" once if there are no chapters. */
  journey: string | null
}

/**
 * BUG-2612-015 - lets the edit page's "Save Profile" carry unsaved journey
 * edits in its own PATCH, under the same rules as "Save draft" (no publish,
 * no agreement). `pending()` is null when nothing differs from the last save.
 */
export type JourneyEditorHandle = {
  pending: () => null | { tooLong: true } | { body: Record<string, unknown> }
  saved: (data: Record<string, unknown>) => void
  failed: (fieldErrors?: Partial<Record<JourneyChapterKey, string>>) => void
}

/** Chapters as compared for "changed since the last save": trimmed, empties ignored. */
const snapshot = (chapters: JourneyChapters, visibility: JourneyVisibility) =>
  JSON.stringify([JOURNEY_CHAPTERS.map((k) => (chapters[k] ?? '').trim()), visibility])

export default function JourneyChaptersEditor({ initial, handle }: { initial: JourneyEditorInitial; handle?: Ref<JourneyEditorHandle> }) {
  const c = journeyChaptersEn
  const { showToast } = useToast()
  const [chapters, setChapters] = useState<JourneyChapters>(() => initialChapters(initial))
  const [visibility, setVisibility] = useState<JourneyVisibility>(initial.journeyVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC')
  const [publishedAt, setPublishedAt] = useState<string | null>(initial.journeyPublishedAt)
  const [termsVersion, setTermsVersion] = useState<string | null>(initial.journeyTermsVersion ?? null)
  // What the editor showed on load / after the last successful save.
  const [savedSnap, setSavedSnap] = useState(() =>
    snapshot(initialChapters(initial), initial.journeyVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC'),
  )
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState<null | 'draft' | 'publish'>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<JourneyChapterKey, string>>>({})

  const overLimit = useMemo(() => JOURNEY_CHAPTERS.some((k) => countWords(chapters[k]) > JOURNEY_MAX_WORDS), [chapters])
  const publishable = isPublishable(chapters) && !overLimit
  // BUG-2612-016 - already live with the current terms: saving updates the
  // live profile, and there is nothing left to agree to or publish. Any other
  // state (never published, Private, older terms) keeps agree + Publish.
  const live = !!publishedAt && visibility === 'PUBLIC' && termsVersion === JOURNEY_TERMS_VERSION

  const applySaved = (data: Record<string, unknown>) => {
    const next = chaptersFromJson(data.journeyChapters)
    const vis: JourneyVisibility = data.journeyVisibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC'
    setChapters(next)
    setVisibility(vis)
    setPublishedAt((data.journeyPublishedAt as string | null) ?? null)
    setTermsVersion((data.journeyTermsVersion as string | null) ?? null)
    setSavedSnap(snapshot(next, vis))
  }

  useImperativeHandle(handle, () => ({
    pending: () => {
      if (snapshot(chapters, visibility) === savedSnap) return null
      if (overLimit) return { tooLong: true }
      return { body: { journeyChapters: chapters, journeyVisibility: visibility, journeyLanguage: 'en' } }
    },
    saved: applySaved,
    failed: (errs) => setFieldErrors(errs ?? {}),
  }))

  const send = async (mode: 'draft' | 'publish') => {
    setBusy(mode)
    setFieldErrors({})
    try {
      const body: Record<string, unknown> = { journeyChapters: chapters, journeyVisibility: visibility, journeyLanguage: 'en' }
      if (mode === 'publish') {
        body.publish = true
        body.agreeTerms = agree
      }
      const res = await fetch('/api/artists/me/', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors)
        throw new Error(c.saveFailed)
      }
      applySaved(data)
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

      {!live && (
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--afa-space-10px)', marginBottom: 'var(--afa-space-3)', cursor: 'pointer' }}>
          <input type="checkbox" data-afa-journey-agree checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 18, height: 18, flexShrink: 0, cursor: 'pointer' }} />
          <span style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-primary)' }}>{c.agreeTerms}</span>
        </label>
      )}

      {!live && !publishable && (
        <p data-afa-journey-publish-hint style={{ fontSize: 'var(--afa-text-micro)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-2)' }}>
          {fill(c.publishHint, { words: JOURNEY_PUBLISH_MIN_WORDS, chapters: JOURNEY_PUBLISH_MIN_CHAPTERS })}
        </p>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
        <Button variant="outline-neutral" size="md" fullWidth={false} onClick={() => send('draft')} disabled={busy !== null || overLimit} data-afa-journey-save>
          {busy === 'draft' ? c.saving : live ? c.saveChanges : c.saveDraft}
        </Button>
        {!live && (
          <Button variant="solid" size="md" fullWidth={false} onClick={() => send('publish')} disabled={busy !== null || !publishable || !agree} data-afa-journey-publish>
            {busy === 'publish' ? c.saving : c.publish}
          </Button>
        )}
      </div>
    </div>
  )
}
