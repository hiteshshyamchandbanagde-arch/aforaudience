"use client"

// The "AforAudience" wordmark text in the header lockups.
// Preview OFF (default, prod): exactly as before, the first "A" in
// --afa-brand-mark red. Preview ON (?newlogo=1): the arch mark beside it
// already is an "A", so the wordmark is one plain colour (Hitesh, 12 Dec:
// "A AforAudience" read as a double A). The text stays "AforAudience",
// so the link's accessible name doesn't change.
//
// `collapseOnNarrow`: on the phone top bar, under 360 px wide, keep only
// the mark on screen; the wordmark becomes visually-hidden text so screen
// readers still hear the brand.

import { useNewLogo } from "@/components/brand/NewLogoProvider"

export default function BrandWordmark({ collapseOnNarrow = false }: { collapseOnNarrow?: boolean } = {}) {
  const on = useNewLogo()
  if (!on) {
    return (
      <>
        <span style={{ color: "var(--afa-brand-mark)" }}>A</span>forAudience
      </>
    )
  }
  return (
    <span
      data-testid="brand-wordmark"
      className={collapseOnNarrow ? "max-[359px]:sr-only" : undefined}
      style={{ color: "var(--afa-text-primary)" }}
    >
      AforAudience
    </span>
  )
}
