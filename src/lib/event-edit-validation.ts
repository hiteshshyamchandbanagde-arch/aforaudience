// BUG-2612-042 - event edit validation: every error at once, inline, in
// the form's order, with copy that fits the event's state.
// - A LIVE event (or any save that is not publishing a draft) never says
//   "before publishing": the toast is "Fix these to save" and the field
//   lines just say what to enter.
// - Publishing a draft keeps the "before publishing" lines.
// The page renders each error under its field, focuses + scrolls to the
// first one, and shows one toast at most.
import { checkEventLimits, eventLimitMessage, type EventLimitText } from './event-limits'

/** In the edit form's DOM order: the first one listed is the one focused. */
export const EDIT_ERROR_FIELDS = ['ticketTiers', 'totalSeats', 'ticketPrice', 'defaultFeeAmount', 'defaultBuyInAmount', 'bookingAmount'] as const
export type EditErrorField = (typeof EDIT_ERROR_FIELDS)[number]
export type EditFieldError = { field: EditErrorField; message: string }

export type EditValidationMode = 'publishDraft' | 'save'

/** "publishDraft" only when a DRAFT is being published; a live event's edit is a plain save. */
export function editValidationMode(eventStatus: string | null | undefined, publishOverride?: boolean): EditValidationMode {
  return eventStatus === 'DRAFT' && publishOverride === true ? 'publishDraft' : 'save'
}

export interface EditValidationText extends EventLimitText {
  offerBeforePublish: string
  feeBeforePublish: string
  buyInBeforePublish: string
  offerRequired: string
  feeRequired: string
  buyInRequired: string
  offerTooHigh: string
  feeTooHigh: string
  buyInTooHigh: string
  missingSectionPrice: string
  paidVenueSoonNote: string
}

export interface EditValidationInput {
  mode: EditValidationMode
  /** Live events always need these filled; a draft saved as a draft does not. */
  requireAmounts: boolean
  venueId: string | null | undefined
  bookingAmount: string
  venueAmountBlockedByWave: boolean
  defaultCompensationType: string
  defaultFeeAmount: string
  defaultBuyInAmount: string
  usingTierPricing: boolean
  isFree: boolean
  tierPricesMissing: boolean
  totalSeats: string
  venueCapacity: number | null
  ticketPrice: string | null
  tierPrices: number[]
}

export const MAX_INR_AMOUNT = 10_000_000

export function collectEventEditErrors(
  input: EditValidationInput,
  t: EditValidationText,
  money: (n: number) => string,
): EditFieldError[] {
  const publish = input.mode === 'publishDraft'
  const found: Partial<Record<EditErrorField, string>> = {}
  const add = (field: EditErrorField, message: string) => {
    if (!found[field]) found[field] = message
  }
  const max = money(MAX_INR_AMOUNT)

  if (input.usingTierPricing && !input.isFree && input.tierPricesMissing) add('ticketTiers', t.missingSectionPrice)
  // Seats and price checked separately, so both can show at once.
  const seats = checkEventLimits({ totalSeats: input.totalSeats, venueCapacity: input.venueCapacity, isFree: true })
  if (seats) add(seats.field, eventLimitMessage(seats, t, money))
  const price = checkEventLimits({ isFree: input.isFree, ticketPrice: input.ticketPrice, tierPrices: input.tierPrices })
  if (price) add(price.field, eventLimitMessage(price, t, money))

  if (input.requireAmounts && input.defaultCompensationType === 'PAID' && !input.defaultFeeAmount) add('defaultFeeAmount', publish ? t.feeBeforePublish : t.feeRequired)
  if (input.defaultFeeAmount && Number(input.defaultFeeAmount) > MAX_INR_AMOUNT) add('defaultFeeAmount', t.feeTooHigh.replace('{max}', max))
  if (input.requireAmounts && input.defaultCompensationType === 'BUY_IN' && !input.defaultBuyInAmount) add('defaultBuyInAmount', publish ? t.buyInBeforePublish : t.buyInRequired)
  if (input.defaultBuyInAmount && Number(input.defaultBuyInAmount) > MAX_INR_AMOUNT) add('defaultBuyInAmount', t.buyInTooHigh.replace('{max}', max))

  if (input.requireAmounts && input.venueId && !input.bookingAmount) add('bookingAmount', publish ? t.offerBeforePublish : t.offerRequired)
  if (input.bookingAmount && Number(input.bookingAmount) > MAX_INR_AMOUNT) add('bookingAmount', t.offerTooHigh.replace('{max}', max))
  if (input.venueAmountBlockedByWave) add('bookingAmount', t.paidVenueSoonNote)

  return EDIT_ERROR_FIELDS.filter((f) => found[f]).map((field) => ({ field, message: found[field] as string }))
}

/** The one toast: the single error itself, or the "fix these" line when there are several (or on a plain save). */
export function editErrorToast(errors: EditFieldError[], mode: EditValidationMode, fixToSave: string): string | null {
  if (errors.length === 0) return null
  if (errors.length === 1 && mode === 'publishDraft') return errors[0].message
  return fixToSave
}
