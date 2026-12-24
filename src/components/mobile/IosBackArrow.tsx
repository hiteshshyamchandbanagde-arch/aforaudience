'use client'

// Batch 3 item 7 (24 Dec) - iOS has no system back button, so in the
// installed app (Home Screen) a page without a BackLink had no way back.
// One shared arrow at the left of the mobile top bar, shown only when
// the app is installed (display-mode: standalone or navigator.standalone),
// on iOS, not on a tab-bar root page, and with no BackLink on the page.
// Tap: router.back() when there is an in-app page before this one,
// otherwise the section's root (never leaves the app). Android and
// browsers render nothing, so they are unchanged.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useLocale } from '@/lib/i18n/translate'
import { hasInAppPrevious, isIosDevice, nextNavStack, sectionRoot, showIosBack } from '@/lib/ios-back'
import { backLinkOnPage, subscribeBackLink } from '@/lib/backlink-presence'

const STACK_KEY = 'afa-nav-stack'

function readStack(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(STACK_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

export default function IosBackArrow() {
  const pathname = usePathname()
  const router = useRouter()
  const { data: session } = useSession()
  const { t } = useLocale()
  const role = (session?.user as { role?: string } | undefined)?.role
  const [env, setEnv] = useState<{ standalone: boolean; ios: boolean } | null>(null)
  const [stack, setStack] = useState<string[]>([])
  const hasBackLink = useSyncExternalStore(subscribeBackLink, backLinkOnPage, () => false)

  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean }
    const standalone = window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
    setEnv({ standalone, ios: isIosDevice(nav.userAgent, nav.platform || '', nav.maxTouchPoints || 0) })
  }, [])

  // The in-app trail, kept for every visitor (cheap), read only by the arrow.
  useEffect(() => {
    if (!pathname) return
    const next = nextNavStack(readStack(), pathname)
    try {
      sessionStorage.setItem(STACK_KEY, JSON.stringify(next))
    } catch {}
    setStack(next)
  }, [pathname])

  if (!env || !showIosBack({ ...env, pathname, role, backLinkOnPage: hasBackLink })) return null

  const onBack = () => {
    if (hasInAppPrevious(stack)) router.back()
    else router.push(sectionRoot(pathname))
  }

  return (
    <button
      type="button"
      data-afa-ios-back=""
      onClick={onBack}
      aria-label={t.nav.goBack}
      style={{
        flexShrink: 0,
        width: '44px',
        height: '44px',
        marginInlineStart: 'calc(-1 * var(--afa-space-2))',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 'none',
        background: 'transparent',
        color: 'var(--afa-text-primary)',
        borderRadius: 'var(--afa-radius-pill)',
        padding: 0,
        cursor: 'pointer',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}
