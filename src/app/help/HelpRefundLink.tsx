'use client'

// Batch 4 A2 item 7 - the refund policy could not be found on a phone. Help
// & FAQ links it under the title, in the visitor's language (same text as
// the home page footer link). Same tab, so the iPhone back arrow returns here.
import Link from 'next/link'
import { useLocale } from '@/lib/i18n/translate'
import { REFUND_POLICY_HREF } from '@/components/RefundPolicyLink'

export default function HelpRefundLink() {
  const { t } = useLocale()
  return (
    <p style={{ margin: '0 0 var(--afa-space-6)', fontSize: 'var(--afa-text-ui)' }}>
      <Link href={REFUND_POLICY_HREF} data-afa-help-refund-policy style={{ color: 'var(--afa-selected)', fontWeight: 600, textDecoration: 'underline' }}>
        {t.homePage.footerRefundPolicy}
      </Link>
    </p>
  )
}
