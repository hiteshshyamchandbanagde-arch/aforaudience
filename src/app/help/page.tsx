import type { Metadata } from "next"
import { notFound } from "next/navigation"
import SiteNav from "@/components/SiteNav"
import { isFlagOn } from "@/lib/feature-flags"
import { FAQ_SECTIONS } from "@/lib/faq-content"
import HelpAccordion from "./HelpAccordion"
import HelpRefundLink from "./HelpRefundLink"

export const metadata: Metadata = {
  title: "Help & FAQ",
  description: "Answers about alerts, booking, artists, organisers and signing in on AforAudience.",
}

// GEN-2612-009 - read FLAG_FAQ per request, so turning the flag on in
// Vercel needs no rebuild. OFF: a plain 404, no hint the page exists.
export const dynamic = "force-dynamic"

export default function HelpPage() {
  if (!isFlagOn("FAQ")) notFound()
  return (
    <main style={{ minHeight: "100vh", background: "var(--afa-surface-page)", fontFamily: "var(--font-sans)" }}>
      <SiteNav />
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "var(--afa-space-40px) var(--afa-space-5) var(--afa-space-64px)" }}>
        <h1 style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-display)", fontWeight: 700, color: "var(--afa-text-primary)", marginBottom: "var(--afa-space-4)" }}>
          Help &amp; FAQ
        </h1>
        <HelpRefundLink />
        <HelpAccordion sections={FAQ_SECTIONS} />
      </div>
    </main>
  )
}
