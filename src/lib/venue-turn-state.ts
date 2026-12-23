// GEN-2612-018 (approved) - a venue booking's status, coloured by whose
// turn it is. One pure rule; the organiser event page and the owner's
// Bookings page both read it.
//   AMBER  = waiting on the other side
//   ORANGE = your action
//   GREEN  = done
//   RED    = problem
// Tones map onto existing STATUS_TONE entries (gold / orange / sage / error).

export type VenueTurnTone = 'amber' | 'orange' | 'green' | 'red'
export type VenueTurnViewer = 'ORGANISER' | 'VENUE_OWNER'
export type VenueTurnStage = 'REQUEST_SENT' | 'ACCEPTED_UNPAID' | 'MARKED_PAID' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED' | 'OWNER_CANCELLED'

/** The dictionary key under `venueTurn` for the line's text. */
export type VenueTurnMessageKey =
  | 'orgRequestSent'
  | 'orgPayNow'
  | 'orgMarkedPaid'
  | 'confirmed'
  | 'orgDeclined'
  | 'expired'
  | 'cancelled'
  | 'orgOwnerCancelledConfirmed'
  | 'ownerAcceptOrReject'
  | 'ownerWaitingPayment'
  | 'ownerConfirmPaid'

export type VenueTurnAction = 'MESSAGE_OWNER' | 'PAY_NOW' | 'CHOOSE_VENUE' | 'ACCEPT_REJECT' | 'CONFIRM_RECEIVED' | null

export interface VenueTurnState {
  stage: VenueTurnStage
  tone: VenueTurnTone
  messageKey: VenueTurnMessageKey
  action: VenueTurnAction
}

export interface VenueTurnBooking {
  status: string
  directPayStatus?: string | null
  cancelledBy?: string | null
  /** Part C (23 Dec) - set once the booking was CONFIRMED: an owner cancel after it is not a "decline". */
  confirmedAt?: string | Date | null
  /** B1 (23 Dec) - an online refund running (e.g. slot_conflict): never "pay now". */
  onlineRefundStatus?: string | null
}

export function venueTurnStage(b: VenueTurnBooking): VenueTurnStage {
  if (b.status === 'CONFIRMED') return 'CONFIRMED'
  if (b.onlineRefundStatus && (b.directPayStatus === 'AWAITING_PAYMENT' || b.directPayStatus === 'PAID_MARKED')) return 'CANCELLED'
  if (b.status === 'CANCELLED' || b.status === 'REFUNDED') {
    if (b.directPayStatus === 'EXPIRED') return 'EXPIRED'
    if (b.confirmedAt && b.cancelledBy === 'VENUE_OWNER') return 'OWNER_CANCELLED'
    // Declined = the owner said no before any payment step started.
    if (!b.directPayStatus || b.cancelledBy === 'VENUE_OWNER') return b.cancelledBy === 'ORGANISER' ? 'CANCELLED' : 'DECLINED'
    return 'CANCELLED'
  }
  if (b.directPayStatus === 'EXPIRED') return 'EXPIRED'
  if (b.directPayStatus === 'CANCELLED') return 'CANCELLED'
  if (b.directPayStatus === 'AWAITING_PAYMENT') return 'ACCEPTED_UNPAID'
  if (b.directPayStatus === 'PAID_MARKED') return 'MARKED_PAID'
  if (b.directPayStatus === 'CONFIRMED') return 'CONFIRMED'
  return 'REQUEST_SENT'
}

export function venueTurnState(booking: VenueTurnBooking | null | undefined, viewer: VenueTurnViewer): VenueTurnState | null {
  if (!booking) return null
  const stage = venueTurnStage(booking)
  const org = viewer === 'ORGANISER'
  switch (stage) {
    case 'REQUEST_SENT':
      return org
        ? { stage, tone: 'amber', messageKey: 'orgRequestSent', action: 'MESSAGE_OWNER' }
        : { stage, tone: 'orange', messageKey: 'ownerAcceptOrReject', action: 'ACCEPT_REJECT' }
    case 'ACCEPTED_UNPAID':
      return org
        ? { stage, tone: 'orange', messageKey: 'orgPayNow', action: 'PAY_NOW' }
        : { stage, tone: 'amber', messageKey: 'ownerWaitingPayment', action: null }
    case 'MARKED_PAID':
      return org
        ? { stage, tone: 'amber', messageKey: 'orgMarkedPaid', action: null }
        : { stage, tone: 'orange', messageKey: 'ownerConfirmPaid', action: 'CONFIRM_RECEIVED' }
    case 'CONFIRMED':
      return { stage, tone: 'green', messageKey: 'confirmed', action: null }
    case 'DECLINED':
      return { stage, tone: 'red', messageKey: org ? 'orgDeclined' : 'cancelled', action: org ? 'CHOOSE_VENUE' : null }
    case 'EXPIRED':
      return { stage, tone: 'red', messageKey: 'expired', action: org ? 'CHOOSE_VENUE' : null }
    case 'CANCELLED':
      return { stage, tone: 'red', messageKey: 'cancelled', action: org ? 'CHOOSE_VENUE' : null }
    case 'OWNER_CANCELLED':
      return { stage, tone: 'red', messageKey: org ? 'orgOwnerCancelledConfirmed' : 'cancelled', action: org ? 'CHOOSE_VENUE' : null }
  }
}

/** Tone -> STATUS_TONE key (existing tokens only). */
export const TURN_TONE_TO_STATUS: Record<VenueTurnTone, 'gold' | 'orange' | 'sage' | 'error'> = {
  amber: 'gold',
  orange: 'orange',
  green: 'sage',
  red: 'error',
}

/** Fill {owner} {amount} {date} {deadline} in a message template. */
export function fillTurnMessage(template: string, vars: Record<string, string | null | undefined>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m))
}

/** GEN-2612-018 - Publish while the venue is still pending goes live only once it is confirmed. */
export function venuePendingForPublish(b: VenueTurnBooking | null | undefined): boolean {
  if (!b) return false
  const s = venueTurnStage(b)
  return s === 'REQUEST_SENT' || s === 'ACCEPTED_UNPAID' || s === 'MARKED_PAID'
}
