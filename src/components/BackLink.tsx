'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { registerBackLink } from '@/lib/backlink-presence'

// Feedback 5b3ba5cf: 27+ pages each rolled their own back-link text/style
// independently - confirmed real inconsistency before building (some said
// "Back to Home" with no arrow, others "← Back to Dashboard", others
// "← Back to venue" with inconsistent casing). One shared component,
// standard arrow + Title Case, dropped in wherever a page needs a
// "go back" link below the main nav.
export default function BackLink({ href, label }: { href: string; label: string }) {
  // Batch 3 item 7 - the iOS installed-app header arrow hides while a
  // BackLink is on the page (never two back controls).
  useEffect(() => registerBackLink(), [])
  return (
    <Link
      href={href}
      data-afa-backlink=""
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--afa-space-1)',
        fontSize: 'var(--afa-text-ui)',
        fontWeight: 600,
        color: 'var(--afa-fill-solid)',
        textDecoration: 'none',
        marginBottom: 'var(--afa-space-4)',
      }}
    >
      ← {label}
    </Link>
  )
}
