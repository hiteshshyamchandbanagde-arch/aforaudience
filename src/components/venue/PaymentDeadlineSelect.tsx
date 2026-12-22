'use client'
// GEN-2612-023 (Hitesh, 22 Dec 2026) - the venue owner picks how long the
// organiser has to pay after the owner accepts. Shared by venue create and
// edit so both forms offer the same four options.
import type { CSSProperties } from 'react'
import { useLocale } from '@/lib/i18n/translate'
import { VENUE_PAYMENT_DEADLINES, type VenuePaymentDeadline } from '@/lib/venue-direct-pay'

export default function PaymentDeadlineSelect({
  value,
  onChange,
  labelStyle,
  inputStyle,
}: {
  value: VenuePaymentDeadline
  onChange: (v: VenuePaymentDeadline) => void
  labelStyle: CSSProperties
  inputStyle: CSSProperties
}) {
  const { t } = useLocale()
  const ve = t.venueDashboard.venueEdit
  return (
    <div data-testid="venue-payment-deadline" style={{ marginTop: 'var(--afa-space-4)', paddingTop: 'var(--afa-space-4)', borderTop: '1px solid var(--afa-tint-08)' }}>
      <label htmlFor="venue-payment-deadline-select" style={labelStyle}>{ve.paymentDeadline}</label>
      <select
        id="venue-payment-deadline-select"
        data-testid="venue-payment-deadline-select"
        value={value}
        onChange={(e) => onChange(e.target.value as VenuePaymentDeadline)}
        style={{ ...inputStyle, maxWidth: '320px' }}
      >
        {VENUE_PAYMENT_DEADLINES.map((d) => (
          <option key={d} value={d}>{ve.paymentDeadlineOptions[d]}</option>
        ))}
      </select>
      <p style={{ fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-secondary)', marginTop: 'var(--afa-space-1)' }}>{ve.paymentDeadlineHelp}</p>
    </div>
  )
}
