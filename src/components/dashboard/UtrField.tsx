'use client'

// BUG-2612-019 part B - the payer's UPI reference (UTR) field, shared by
// DirectPayBookings (organiser pays venue) and PerformanceDirectPay (artist
// buy-ins / organiser fees). The UTR is the only proof the payee can check in
// their bank app, so the field says so and softly warns when it is not 12
// digits (still submittable: cash payers leave it empty). Design tokens only.

import { Field } from '@/components/dashboard/VenuePortalUI'
import { utrHint } from '@/lib/utr'

export default function UtrField({
  id,
  value,
  onChange,
  label,
  help,
  unusual,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  label: string
  help: string
  unusual: string
}) {
  const hint = utrHint(value)
  const helpId = `utr-help-${id}`
  const warnId = `utr-warn-${id}`
  return (
    <div data-afa-utr-field style={{ display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-1)', maxWidth: '320px', width: '100%' }}>
      <label htmlFor={`utr-${id}`} style={{ fontSize: 'var(--afa-text-ui)', fontWeight: 600, color: 'var(--afa-text-primary)' }}>
        {label}
      </label>
      <Field
        id={`utr-${id}`}
        inputMode="numeric"
        autoComplete="off"
        maxLength={100}
        value={value}
        aria-describedby={hint === 'unusual' ? `${helpId} ${warnId}` : helpId}
        aria-invalid={hint === 'unusual' ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <div id={helpId} style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-text-secondary)' }}>
        {help}
      </div>
      {hint === 'unusual' && (
        <div id={warnId} role="status" data-afa-utr-warning style={{ fontSize: 'var(--afa-text-ui)', color: 'var(--afa-amber)' }}>
          {unusual}
        </div>
      )}
    </div>
  )
}
