// 23 Dec B2-B - a buy-in paid ONLINE uses the online rule instead (7 days,
// artistWithdrawRefundTerms): "₹X will be refunded in full." / "Your ₹X
// will not be refunded." The 15-day text stays for cash/UPI only.
// 12 Nov - the ConfirmDialog body for cancelling a CONFIRMED direct-pay
// performance: states the refund outcome (same helper the API uses, 15-day
// term vs the event date) before anything changes. Shared by the direct-pay
// panel (PerformanceDirectPay) and the artist's own upcoming list, which
// cancels through POST /api/performances/[id]/cancel.
import { DIRECT_PAY_FULL_REFUND_MIN_DAYS } from '@/lib/direct-pay-terms'
import { formatINR } from '@/lib/money-display'
import type { Dictionary } from '@/lib/i18n/translate'
import { cancelConfirmedOutcome } from '@/lib/venue-direct-pay'
import { artistWithdrawRefundTerms } from '@/lib/artist-online-pay'

export function performanceCancelOutcomeBody(opts: {
  eventDate: string | Date
  confirmedAt: string | Date | null | undefined
  amount: number
  payeeName: string
  payerName: string
  v: Dictionary['venueDirectPay']
  s: Dictionary['performanceDirectPay']
  /** 23 Dec B2-B - a buy-in paid online: the online rule (same function as the refund). */
  onlineBuyIn?: boolean
  /** Who cancels: the organiser cancelling an online buy-in = full refund. Default ARTIST. */
  actor?: 'ARTIST' | 'ORGANISER'
}) {
  const { v, s } = opts
  if (opts.onlineBuyIn) {
    const full = opts.actor === 'ORGANISER' || artistWithdrawRefundTerms(opts.eventDate).full
    return (
      <span data-afa-cancel-outcome={full ? 'ONLINE_FULL' : 'ONLINE_NONE'}>
        {(full ? s.cancelOnlineFull : s.cancelOnlineNone).replaceAll('{amount}', formatINR(opts.amount))}
      </span>
    )
  }
  const outcome = cancelConfirmedOutcome(opts.eventDate, Date.now(), opts.confirmedAt != null)
  const line = outcome === 'DUE' ? v.cancelOutcomeDue : outcome === 'AS_AGREED' ? v.cancelOutcomeAsAgreed : v.cancelOutcomeNone
  return (
    <span data-afa-cancel-outcome={outcome ?? 'NONE'}>
      {line.replaceAll('{days}', String(DIRECT_PAY_FULL_REFUND_MIN_DAYS)).replaceAll('{amount}', formatINR(opts.amount))}
      {outcome && (
        <>
          <br />
          {s.cancelOutcomeNote.replace('{payee}', opts.payeeName).replace('{payer}', opts.payerName)}
        </>
      )}
    </span>
  )
}
