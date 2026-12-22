import { NextResponse } from "next/server"
import { isFlagOn } from "@/lib/feature-flags"

// G6 (22 Dec 2026) - the client-visible feature flags, read on the server
// (feature-flags.ts has no NEXT_PUBLIC_ variant on purpose). Only flags that
// gate UI for everyone are listed; nothing user-specific.
export const dynamic = "force-dynamic"

export function GET() {
  return NextResponse.json(
    { faq: isFlagOn("FAQ"), installPrompt: isFlagOn("INSTALL_PROMPT"), audienceUpi: isFlagOn("AUDIENCE_UPI") },
    { headers: { "Cache-Control": "no-store" } },
  )
}
