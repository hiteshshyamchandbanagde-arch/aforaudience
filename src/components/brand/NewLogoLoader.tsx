"use client"

// BrandLoader's switch: with the new-logo preview ON it shows the v2
// Loader (static mark, birds circling, breathing text); OFF it renders
// BrandLoader's own current loader (passed as children) unchanged.

import LogoStage from "@/components/brand/LogoStage"
import { useNewLogo } from "@/components/brand/NewLogoProvider"
import { v2LoaderText } from "@/lib/loader-text"

export default function NewLogoLoader({ label, children }: { label?: string; children: React.ReactNode }) {
  const on = useNewLogo()
  if (!on) return <>{children}</>
  // No label = "Finding shows near you"; a page's own label (even "Loading...") is kept (BUG-2612-039).
  const text = v2LoaderText(label)
  return (
    <div role="status" aria-live="polite" data-testid="brand-loader-v2" style={{ display: "flex", justifyContent: "center", padding: "var(--afa-space-32px) 0" }}>
      <LogoStage version="loader" play loaderText={text} />
    </div>
  )
}
