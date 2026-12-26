'use client'
// Batch 4 C2 item 1 (25 Dec 2026) - on the artist's booked slot, after the
// organiser changed the show and the offer is open: what changed, then
// Stay (POST keep-schedule) or Leave (one confirm saying what comes back
// and from whom, then the existing cancel route). Doing nothing keeps the
// slot. Everything shown comes from the server (api/artists/me changeOffer);
// no rule here. The schedule push opens /dashboard/artist, where this box is.
import { useState } from 'react'
import Button from '@/components/ui/Button'
import { useConfirm } from '@/components/ConfirmDialog'
import { formatDate } from '@/lib/format-date'
import { formatINR } from '@/lib/money-display'
import { useLocale } from '@/lib/i18n/translate'
import type { LineupChangeCard } from '@/lib/lineup-change-card'

type OpenCard = Extract<LineupChangeCard, { open: true }>

const ACTION_STYLE: React.CSSProperties = { minHeight: 44, whiteSpace: 'normal', textAlign: 'center' }

export default function LineupChangeBox({ performanceId, offer, orgName, onDone }: { performanceId: string; offer: OpenCard; orgName: string; onDone: () => void | Promise<void> }) {
  const { t: tr, locale } = useLocale()
  const a = tr.artistDashboard
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const when = (v: OpenCard['was']) =>
    `${formatDate(v.startAt, 'medium', locale)}, ${formatDate(v.startAt, 'time', locale)} · ${v.venueName ? `${v.venueName}, ` : ''}${v.city ?? a.changeVenueTbd}`
  const until = formatDate(offer.until, 'dateTime', locale)
  const amount = formatINR(offer.amount)
  const leaveLabel = (offer.money === 'refund' ? a.changeLeaveRefund : a.changeLeave).replace('{time}', until)
  const leaveBody =
    offer.money === 'refund'
      ? (offer.online ? a.changeLeaveOnline : a.changeLeaveOffline).replace('{amount}', amount).replace('{org}', orgName)
      : offer.money === 'fee_paid'
        ? a.changeLeaveFee.replace('{amount}', amount).replace('{org}', orgName)
        : a.changeLeaveNone

  const send = async (path: string) => {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/performances/${performanceId}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (!res.ok) throw new Error('failed')
      await onDone()
    } catch {
      setError(a.changeFailed)
    } finally {
      setBusy(false)
    }
  }
  const stay = () => send('keep-schedule')
  const leave = async () => {
    if (!(await confirm({ title: a.changeLeaveTitle, body: leaveBody, confirmLabel: a.changeLeaveCta, cancelLabel: a.changeStay, destructive: true }))) return
    await send('cancel')
  }

  return (
    <div
      data-afa-lineup-change={performanceId}
      data-afa-lineup-change-money={offer.money}
      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 'var(--afa-space-2)', padding: 'var(--afa-space-3)', borderRadius: 'var(--afa-radius-md)', border: '1px solid var(--afa-tint-08)', background: 'var(--afa-tint-04)' }}
    >
      <p style={{ margin: 0, fontWeight: 600, fontSize: 'var(--afa-text-body)', color: 'var(--afa-text-primary)' }}>{a.changeTitle}</p>
      <p data-afa-lineup-change-was style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.7, overflowWrap: 'anywhere' }}>{a.changeWas.replace('{when}', when(offer.was))}</p>
      <p data-afa-lineup-change-now style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', overflowWrap: 'anywhere' }}>{a.changeNow.replace('{when}', when(offer.now))}</p>
      <p data-afa-lineup-change-keep-note style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.85 }}>{a.changeKeepNote}</p>
      {offer.money === 'fee_paid' && (
        <p data-afa-lineup-change-fee-note style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-text-primary)', opacity: 0.85 }}>{a.changeFeeNote}</p>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--afa-space-2)' }}>
        <Button data-afa-lineup-stay variant="primary" size="sm" fullWidth={false} onClick={stay} disabled={busy} style={{ ...ACTION_STYLE, flex: '1 1 8rem' }}>
          {a.changeStay}
        </Button>
        <Button data-afa-lineup-leave variant="outline-neutral" size="sm" fullWidth={false} onClick={leave} disabled={busy} style={{ ...ACTION_STYLE, flex: '2 1 12rem' }}>
          {leaveLabel}
        </Button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 'var(--afa-text-small)', color: 'var(--afa-error-bright)' }}>{error}</p>}
    </div>
  )
}
