'use client'
// GEN-2612-018 - one status line for a venue booking, coloured by whose
// turn it is (venueTurnState). Used on the organiser event page and the
// venue owner's Bookings cards.
import Link from 'next/link'
import MessageButton from '@/components/MessageButton'
import { STATUS_TONE } from '@/lib/statusStyle'
import { useLocale } from '@/lib/i18n/translate'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'
import { payNowHref } from '@/lib/direct-pay-honesty'
import { venueTurnState, fillTurnMessage, TURN_TONE_TO_STATUS, type VenueTurnBooking, type VenueTurnViewer } from '@/lib/venue-turn-state'

export interface VenueTurnLineBooking extends VenueTurnBooking {
  id: string
  amount: number
  createdAt?: string | null
  expiresAt?: string | null
}

export default function VenueTurnLine({
  booking,
  viewer,
  ownerName,
  chooseVenueHref,
  timesChanged = false,
}: {
  booking: VenueTurnLineBooking
  viewer: VenueTurnViewer
  /** Venue (owner) name shown as {owner}. */
  ownerName: string
  /** Organiser only: where "Choose another venue" goes. */
  chooseVenueHref?: string
  /** BUG-2612-047 - accepted hourly booking whose event times changed since. */
  timesChanged?: boolean
}) {
  const { t, locale } = useLocale()
  const v = t.venueTurn
  const state = venueTurnState(booking, viewer)
  if (!state) return null
  const tone = STATUS_TONE[TURN_TONE_TO_STATUS[state.tone]]
  const when = (iso?: string | null) => (iso ? formatDate(iso, 'medium', locale) + ', ' + new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : '')
  const template = state.messageKey === 'orgPayNow' && !booking.expiresAt ? v.orgPayNowNoDeadline : v[state.messageKey]
  const text = fillTurnMessage(template, {
    owner: ownerName,
    amount: formatINR(booking.amount),
    date: when(booking.createdAt),
    deadline: when(booking.expiresAt),
  })
  const actionStyle = { fontSize: 'var(--afa-text-ui)', fontWeight: 700, color: 'inherit', textDecoration: 'underline', whiteSpace: 'nowrap' as const }

  return (
    <div
      role="status"
      data-afa-venue-turn={state.stage}
      data-afa-venue-turn-tone={state.tone}
      style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--afa-space-3)',
        background: tone.bg, color: tone.color, borderLeft: '4px solid currentColor',
        borderRadius: 'var(--afa-radius-lg)', padding: 'var(--afa-space-14px) var(--afa-space-4)', marginBottom: 'var(--afa-space-5)',
      }}
    >
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <p data-afa-venue-turn-text style={{ margin: 0, fontSize: 'var(--afa-text-ui)', fontWeight: 600, overflowWrap: 'anywhere' }}>{text}</p>
        {timesChanged && (
          <p data-afa-times-changed style={{ margin: 'var(--afa-space-1) 0 0', fontSize: 'var(--afa-text-small)', fontWeight: 600 }}>{v.timesChanged}</p>
        )}
      </div>
      {state.action === 'MESSAGE_OWNER' && (
        <MessageButton contextType="VENUE_BOOKING" contextId={booking.id} label={v.messageOwner} />
      )}
      {state.action === 'PAY_NOW' && (
        <Link href={payNowHref(booking.id)} data-afa-turn-pay-now style={actionStyle}>{v.payNow}</Link>
      )}
      {state.action === 'CHOOSE_VENUE' && chooseVenueHref && (
        <Link href={chooseVenueHref} data-afa-turn-choose-venue style={actionStyle}>{v.chooseVenue}</Link>
      )}
    </div>
  )
}
