"use client"

// The "AforAudience" wordmark text in the header lockups: the first "A" in
// --afa-brand-mark red, then "forAudience", with the preview ON or OFF
// (Hitesh, 12 Dec 16:31: "miss the red A", so the plain variant is gone).
// The text stays "AforAudience", so the link's accessible name doesn't
// change.
//
// `collapseOnNarrow`: on the phone top bar, under 360 px wide, with the
// preview ON keep only the mark on screen; the wordmark becomes
// visually-hidden text so screen readers still hear the brand. OFF there
// is no mark, so the wordmark always shows.

import { useNewLogo } from "@/components/brand/NewLogoProvider"

export default function BrandWordmark({ collapseOnNarrow = false }: { collapseOnNarrow?: boolean } = {}) {
  const on = useNewLogo()
  return (
    <span
      data-testid="brand-wordmark"
      className={on && collapseOnNarrow ? "max-[359px]:sr-only" : undefined}
    >
      <span data-testid="brand-wordmark-a" style={{ color: "var(--afa-brand-mark)" }}>A</span>forAudience
    </span>
  )
}
