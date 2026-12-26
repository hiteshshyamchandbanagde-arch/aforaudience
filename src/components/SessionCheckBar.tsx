'use client'

// Batch 4 A1 item 2 - shown only when the sign-in guard
// (src/lib/sign-in-guard.ts) got no answer from /api/auth/session after
// its tries: the person stays on the page instead of being sent to
// /login. Tapping it (or the device coming back online) asks again.
import { useEffect, useSyncExternalStore } from 'react'
import { useLocale } from '@/lib/i18n/translate'
import Button from '@/components/ui/Button'
import { getGuardState, getServerGuardState, retrySignInCheck, subscribeGuardState } from '@/lib/sign-in-guard'

export default function SessionCheckBar() {
  const state = useSyncExternalStore(subscribeGuardState, getGuardState, getServerGuardState)
  const { t } = useLocale()

  useEffect(() => {
    if (state !== 'offline') return
    window.addEventListener('online', retrySignInCheck)
    return () => window.removeEventListener('online', retrySignInCheck)
  }, [state])

  if (state !== 'offline') return null
  return (
    <Button
      // bare-reason: a full-width fixed status bar (same look as OfflineBanner), not a CTA; no variant is a top bar
      variant="bare"
      type="button"
      role="status"
      aria-live="polite"
      data-testid="session-check-bar"
      onClick={retrySignInCheck}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
        width: '100%',
        border: 'none',
        cursor: 'pointer',
        background: 'var(--afa-error)',
        color: 'white',
        textAlign: 'center',
        fontSize: 'var(--afa-text-ui)',
        fontWeight: 600,
        padding: 'var(--afa-space-2) var(--afa-space-4)',
      }}
    >
      {t.common.sessionNoConnection}
    </Button>
  )
}
