import { formatClock } from '@/lib/format-date'

// One clock style (owner, 25 Dec 2026): a type="time" field follows the
// phone's own 12/24-hour setting and can't be forced, so the chosen time is
// shown under it in am/pm ("9:00 pm"). Nothing is shown while it is empty.
export default function TimeAmPmHint({ value }: { value: string | null | undefined }) {
  const text = formatClock(value)
  if (!text || text === value) return null
  return (
    <span
      data-afa-time-ampm
      aria-live="polite"
      style={{ display: 'block', fontSize: 'var(--afa-text-ui)', opacity: 0.75, marginTop: 'var(--afa-space-1)' }}
    >
      {text}
    </span>
  )
}
