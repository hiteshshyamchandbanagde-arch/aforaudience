// BUG-2612-044 / BUG-2612-050 - public event page, pay-at-entry price on
// phone. The sticky bar truncated "₹200 · pay Radhe Mausa…" because the
// organiser's name sat in the one-line price. The price is now short
// ("₹200 · Pay at entry", the organiser is already on the page) and the
// card says who to pay on a small line below. Pure so it is self-tested
// (scripts/pay-at-entry-copy.test.ts).

type PayAtEntryDict = {
  headline: string
  payOrganiserLine: string
  payAtVenueLine: string
}

export function payAtEntryCopy(d: PayAtEntryDict, price: number, organiser: string | null | undefined) {
  const name = (organiser ?? '').trim()
  return {
    headline: d.headline.replace('{price}', price.toLocaleString('en-IN')),
    subline: name ? d.payOrganiserLine.replace('{organiser}', name) : d.payAtVenueLine,
  }
}
