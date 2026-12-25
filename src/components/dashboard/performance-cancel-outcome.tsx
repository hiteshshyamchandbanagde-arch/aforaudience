// One 7-day rule (24 Dec 2026) - the ConfirmDialog body for cancelling a
// CONFIRMED direct-pay performance states the exact amount coming back (and
// the pay-back day), or "No refund", with the same helpers the API uses,
// before anything changes. A buy-in paid online: "₹X will be refunded in
// full." or "No refund". Shared by the direct-pay
// panel (PerformanceDirectPay) and the artist's own upcoming list, which
// cancels through POST /api/performances/[id]/cancel.
import { refundDueByLabel } from '@/lib/refund-rule'
import { formatINR } from '@/lib/money-display'
import type { Dictionary } from '@/lib/i18n/translate'
import { cancelConfirmedOutcome, type CancelConfirmedOutcome } from '@/lib/venue-direct-pay'
import { artistCancelOutcome } from '@/lib/artist-online-pay'
import RefundPolicyLink from '@/components/RefundPolicyLink'

export function performanceCancelOutcomeBody(opts: {
  eventDate: string | Date
  confirmedAt: string | Date | null | undefined
  amount: number
  payeeName: string
  payerName: string
  v: Dictionary['venueDirectPay']
  s: Dictionary['performanceDirectPay']
  /** One 7-day rule texts (t.refundRule). */
  r: Dictionary['refundRule']
  locale?: string | null
  /** 23 Dec B2-B - a buy-in paid online: the online rule (same function as the refund). */
  onlineBuyIn?: boolean
  /** Item 4 - an artist fee paid online: repaid by hand, DUE or no refund by the rule. */
  onlineFee?: boolean
  /** Who cancels. Default ARTIST. */
  actor?: 'ARTIST' | 'ORGANISER'
  /** BUY_IN: the artist pays; PAID: the organiser pays. Default from onlineBuyIn, else BUY_IN. */
  kind?: 'BUY_IN' | 'PAID'
}) {
  const { v, s, r } = opts
  const actor = opts.actor ?? 'ARTIST'
  const kind = opts.kind ?? 'BUY_IN'
  if (opts.onlineBuyIn) {
    const full = artistCancelOutcome({ kind: 'BUY_IN', cancelledBy: actor, eventDate: opts.eventDate }) === 'FULL'
    return (
      <>
        <span data-afa-cancel-outcome={full ? 'ONLINE_FULL' : 'ONLINE_NONE'}>
          {full ? s.cancelOnlineFull.replaceAll('{amount}', formatINR(opts.amount)) : r.popupNone}
        </span>
        <br />
        <RefundPolicyLink />
      </>
    )
  }
  const payer = kind === 'BUY_IN' ? 'ARTIST' : 'ORGANISER'
  const outcome = cancelConfirmedOutcome(opts.eventDate, Date.now(), opts.onlineFee || opts.confirmedAt != null, actor === payer ? 'PAYER' : 'RECEIVER')
  const line =
    outcome === 'DUE'
      ? `${r.popupFull.replace('{amount}', formatINR(opts.amount))} ${r.payBackBy.replace('{date}', refundDueByLabel(Date.now(), opts.locale ?? 'en'))}`
      : outcome === 'NO_REFUND'
        ? r.popupNone
        : v.cancelOutcomeNone
  return (
    <>
      <span data-afa-cancel-outcome={outcome ?? 'NONE'}>
        {line}
        {outcome === 'DUE' && (
          <>
            <br />
            {s.cancelOutcomeNote.replace('{payee}', opts.payeeName).replace('{payer}', opts.payerName)}
          </>
        )}
      </span>
      <br />
      <RefundPolicyLink />
    </>
  )
}

/**
 * Item 6 - the outcome the popup above showed, sent with the cancel as
 * `expectedOutcome`. The server answers 409 REFUND_CHANGED when its own
 * answer at the time of the cancel differs (midnight passed).
 */
export function performancePopupOutcome(opts: {
  eventDate: string | Date
  confirmedAt: string | Date | null | undefined
  onlineBuyIn?: boolean
  onlineFee?: boolean
  actor?: 'ARTIST' | 'ORGANISER'
  kind?: 'BUY_IN' | 'PAID'
}): CancelConfirmedOutcome {
  const actor = opts.actor ?? 'ARTIST'
  if (opts.onlineBuyIn) return artistCancelOutcome({ kind: 'BUY_IN', cancelledBy: actor, eventDate: opts.eventDate }) === 'FULL' ? 'DUE' : 'NO_REFUND'
  const payer = (opts.kind ?? 'BUY_IN') === 'BUY_IN' ? 'ARTIST' : 'ORGANISER'
  return cancelConfirmedOutcome(opts.eventDate, Date.now(), !!opts.onlineFee || opts.confirmedAt != null, actor === payer ? 'PAYER' : 'RECEIVER')
}
