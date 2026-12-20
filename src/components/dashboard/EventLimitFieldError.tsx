// BUG-2612-020 - inline error under the seats / ticket price field when an
// event breaks a limit from src/lib/event-limits.ts (create + edit forms).
export function EventLimitFieldError({ message, testId }: { message?: string | null; testId: string }) {
  if (!message) return null
  return (
    <p
      role="alert"
      data-testid={testId}
      style={{ color: 'var(--afa-error)', fontSize: 'var(--afa-text-small)', fontWeight: 600, marginTop: 'var(--afa-space-6px)', marginBottom: 0 }}
    >
      {message}
    </p>
  )
}
