"use client"

// The v2 logo mark next to the "AforAudience" wordmark, shown only when
// the new-logo preview is ON (?newlogo=1). OFF renders nothing, so the
// header looks exactly as before. Decorative (alt=""): the wordmark text
// beside it already names the brand. Sized in em so it follows the
// wordmark's own font size in each header.
//
// Round 2 (Hitesh, 6 Dec): 1.3em -> 1.6em (~23% larger) so the arch is
// readable. The negative block margins (-0.15em each) keep the mark's
// margin box exactly where the 1.3em mark's was (-0.3em..1.0em around the
// baseline), so the line box and the header height don't change: the
// extra 0.15em overhangs above and below.

import { useNewLogo } from "@/components/brand/NewLogoProvider"
import { NEW_LOGO_ASSETS } from "@/lib/new-logo-preview"

// `spot` names where the mark sits (header, footer, login, ...) as
// data-spot, so tests can find one spot when a page shows several.
export default function NewLogoMark({ spot }: { spot?: string } = {}) {
  const on = useNewLogo()
  if (!on) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element -- temporary preview artwork, 96 px file, no optimisation needed
    <img
      src={NEW_LOGO_ASSETS.mark96}
      alt=""
      data-testid="new-logo-mark"
      data-spot={spot}
      width={96}
      height={96}
      style={{ display: "inline-block", height: "1.6em", width: "auto", verticalAlign: "-0.3em", marginBlock: "-0.15em", marginInlineEnd: "var(--afa-space-2)" }}
    />
  )
}
