"use client"

// The v2 logo mark next to the "AforAudience" wordmark, shown only when
// the new-logo preview is ON (?newlogo=1). OFF renders nothing, so the
// header looks exactly as before. Decorative (alt=""): the wordmark text
// beside it already names the brand. Sized in em so it follows the
// wordmark's own font size in each header.

import { useNewLogo } from "@/components/brand/NewLogoProvider"
import { NEW_LOGO_ASSETS } from "@/lib/new-logo-preview"

export default function NewLogoMark() {
  const on = useNewLogo()
  if (!on) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element -- temporary preview artwork, 96 px file, no optimisation needed
    <img
      src={NEW_LOGO_ASSETS.mark96}
      alt=""
      data-testid="new-logo-mark"
      width={96}
      height={96}
      style={{ display: "inline-block", height: "1.3em", width: "auto", verticalAlign: "-0.3em", marginInlineEnd: "var(--afa-space-2)" }}
    />
  )
}
