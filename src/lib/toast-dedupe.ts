// BUG-2612-032 - one message, one toast. Event save showed "Event saved."
// twice and Publish showed "Submitted - waiting on the venue owner..."
// twice, with single DB rows. Every call site fires once from its click
// handler, so the guard lives in the one place every toast passes
// through (ToastProvider.showToast): a toast whose text and kind match
// one already on screen is not added again. Whatever path delivers the
// same toast twice (a replayed handler or effect, a re-mounted page, a
// second delivery around navigation), the person sees it once.

export interface ToastLike {
  message: string
  kind: string
}

/** True when `next` would duplicate a toast already showing. */
export function isDuplicateToast(showing: readonly ToastLike[], next: ToastLike): boolean {
  return showing.some((t) => t.message === next.message && t.kind === next.kind)
}
