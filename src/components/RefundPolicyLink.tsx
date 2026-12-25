'use client'

// Part B item 3 (one 7-day refund rule) - the pay lines and cancel popups
// link to /refund-policy. It opens in a new tab, so a half-filled checkout,
// an open popup or a cancel sheet is still there when the person comes back.
// GEN-2609-118: drawn in --afa-selected like other text links; at checkout
// only the Pay button may be orange (--afa-fill-solid).
import { useLocale } from '@/lib/i18n/translate'

export const REFUND_POLICY_HREF = '/refund-policy/'

export default function RefundPolicyLink({ style }: { style?: React.CSSProperties }) {
  const { t } = useLocale()
  return (
    <a
      href={REFUND_POLICY_HREF}
      target="_blank"
      rel="noopener noreferrer"
      data-afa-refund-policy-link
      style={{ display: 'inline-block', marginTop: 'var(--afa-space-1)', fontSize: 'var(--afa-text-small)', color: 'var(--afa-selected)', textDecoration: 'underline', ...style }}
    >
      {t.refundRule.policyLink}
    </a>
  )
}
