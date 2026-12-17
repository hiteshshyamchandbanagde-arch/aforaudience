"use client"

// BrandLoader's switch: with the new-logo preview ON it shows the v2
// Loader (static mark, birds circling, breathing text); OFF it renders
// BrandLoader's own current loader (passed as children) unchanged.

import LogoStage from "@/components/brand/LogoStage"
import { useNewLogo } from "@/components/brand/NewLogoProvider"

export default function NewLogoLoader({ label, children }: { label?: string; children: React.ReactNode }) {
  const on = useNewLogo()
  if (!on) return <>{children}</>
  // The generic default label reads as "Finding shows near you" in the v2 loader.
  const text = !label || label === "Loading..." ? "Finding shows near you" : label
  return (
    <div role="status" aria-live="polite" data-testid="brand-loader-v2" style={{ display: "flex", justifyContent: "center", padding: "var(--afa-space-32px) 0" }}>
      <LogoStage version="loader" play loaderText={text} />
    </div>
  )
}
