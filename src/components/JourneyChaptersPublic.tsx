// My Journey guided chapters P1a (GEN-2612-002, 13 Dec) - the public
// profile section. Rendered only when the server decided the journey is
// visible (switch ON + PUBLIC + published; see artists/[id]/page.tsx).
// Empty chapters are hidden. Copy: journeyChaptersEn (English until P1b).

import { journeyChaptersEn } from '@/lib/i18n/dictionaries/en'
import { JOURNEY_CHAPTERS, readingMinutes, type JourneyChapters } from '@/lib/journey-chapters'

export default function JourneyChaptersPublic({ chapters }: { chapters: JourneyChapters }) {
  const c = journeyChaptersEn
  const shown = JOURNEY_CHAPTERS.filter((k) => chapters[k]?.trim())
  if (shown.length === 0) return null
  return (
    <section data-afa-journey-public style={{ marginBottom: 'var(--afa-space-28px)' }}>
      <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-lead)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-1)' }}>
        {c.sectionTitle}
      </h3>
      <p data-afa-journey-reading-time style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', marginBottom: 'var(--afa-space-3)' }}>
        {c.readingTime.replace('{n}', String(readingMinutes(chapters)))}
      </p>
      {shown.map((k) => (
        <div key={k} data-afa-journey-public-chapter={k} style={{ marginBottom: 'var(--afa-space-4)' }}>
          <h4 style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-body)', fontWeight: 700, color: 'var(--afa-text-primary)', marginBottom: 'var(--afa-space-6px)' }}>
            {c.chapters[k].title}
          </h4>
          <p style={{ fontSize: 'var(--afa-text-body)', lineHeight: 1.8, color: 'var(--afa-text-primary)', opacity: 0.75, whiteSpace: 'pre-wrap' }}>
            {chapters[k]}
          </p>
        </div>
      ))}
    </section>
  )
}
