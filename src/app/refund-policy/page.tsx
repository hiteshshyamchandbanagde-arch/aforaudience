import type { Metadata } from "next"
import Link from "next/link"
import LegalDocLayout, { H2, P, UL, LI } from "@/components/LegalDocLayout"
import { isFlagOn } from "@/lib/feature-flags"
import { getPaidBookingsEnabled } from "@/lib/platform-settings"
import {
  BUY_IN_EXAMPLE,
  IN_SHORT_NOTE,
  REFUND_POLICY_LAST_UPDATED,
  REFUND_TABLE,
  REFUND_TABLE_HEAD,
  TABLE_NOTE,
  IN_SHORT_LINES,
  inShortFeeNote,
  paymentsLine,
  showChangeParts,
  ticketLines,
  whoPaysLines,
  type RefundPolicyFlags,
} from "@/lib/refund-policy-page"

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy",
  description: "One 7-day rule for refunds on AforAudience: cancel 7 days or more before the show for a full refund.",
}

// The flags decide which payment types the page may name (never one that is off).
export const dynamic = "force-dynamic"

async function readFlags(): Promise<RefundPolicyFlags> {
  // The paid-bookings switch lives in the database; if it can't be read,
  // the page still renders and names no online payment.
  const paid = await getPaidBookingsEnabled().catch(() => false)
  return { online: isFlagOn("RAZORPAY_CONNECT") || paid, audienceUpi: isFlagOn("AUDIENCE_UPI") }
}

// Part B of the one 7-day refund rule (25 Dec 2026): plain words, the days
// from src/lib/refund-rule.ts (text in src/lib/refund-policy-page.ts).
// Anchors other pages link to are kept: no-payments, audience-cancels,
// organiser-cancels, event-changed, standard-term, what-afa-does,
// how-to-cancel, contact.
export default async function RefundPolicyPage() {
  const f = await readFlags()
  const fee = inShortFeeNote(f)
  const cell = { padding: "var(--afa-space-2)", textAlign: "left" as const, verticalAlign: "top" as const, borderBottom: "1px solid var(--afa-tint-12)", overflowWrap: "anywhere" as const }
  return (
    <LegalDocLayout title="Refund & Cancellation Policy" lastUpdated={REFUND_POLICY_LAST_UPDATED}>
      <section
        id="in-short"
        data-afa-refund-in-short
        aria-labelledby="in-short-title"
        style={{
          border: "1px solid var(--afa-tint-12)",
          background: "var(--afa-tint-06)",
          borderRadius: "var(--afa-radius-lg)",
          padding: "var(--afa-space-4)",
          marginBottom: "var(--afa-space-6)",
        }}
      >
        <h2 id="in-short-title" style={{ fontFamily: "var(--font-display)", fontSize: "var(--afa-text-subheading)", fontWeight: 700, marginBottom: "var(--afa-space-2)" }}>
          In short
        </h2>
        {/* One short line per case, the case in bold (owner: ok, 25 Dec 2026). */}
        <ul data-afa-refund-in-short-text style={{ listStyle: "none", padding: 0, margin: 0, marginBottom: "var(--afa-space-2)" }}>
          {IN_SHORT_LINES.map((l) => (
            <li key={l.lead} data-afa-refund-in-short-line style={{ marginBottom: "var(--afa-space-1)" }}>
              <strong>{l.lead}</strong> {l.text}
            </li>
          ))}
        </ul>
        {fee ? (
          <p data-afa-refund-in-short-fee style={{ fontSize: "var(--afa-text-ui)", marginBottom: "var(--afa-space-2)" }}>
            {fee}
          </p>
        ) : null}
        <p style={{ fontSize: "var(--afa-text-ui)", opacity: 0.75 }}>{IN_SHORT_NOTE}</p>
      </section>

      <P>
        AforAudience is a product of Shyamkasturi Productions Private Limited. This policy explains how bookings made
        on AforAudience are cancelled, and who refunds what.
      </P>
      <div id="no-payments" data-afa-refund-payments>
        <P>{paymentsLine(f)}</P>
      </div>

      <H2 id="audience-cancels">1. Tickets</H2>
      <UL>
        {ticketLines(f).map((l) => (
          <LI key={l}>{l}</LI>
        ))}
      </UL>

      <H2 id="organiser-cancels">2. If the show is cancelled or changes</H2>
      {showChangeParts(f).map((p, i) => (
        <P key={p.lead}>
          <span data-afa-refund-show-change id={i === 1 ? "event-changed" : undefined}>
            <strong>{p.lead}</strong> {p.text}
          </span>
        </P>
      ))}

      <H2 id="standard-term">3. Venue hire, artist fees and buy-ins</H2>
      <div style={{ maxWidth: "100%", marginBottom: "var(--afa-space-4)" }}>
        <table data-afa-refund-table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: "var(--afa-text-ui)" }}>
          <thead>
            <tr>
              <th scope="col" style={{ ...cell, fontWeight: 700 }}>{REFUND_TABLE_HEAD.who}</th>
              <th scope="col" style={{ ...cell, fontWeight: 700 }}>{REFUND_TABLE_HEAD.when}</th>
              <th scope="col" style={{ ...cell, fontWeight: 700 }}>{REFUND_TABLE_HEAD.refund}</th>
            </tr>
          </thead>
          <tbody>
            {REFUND_TABLE.map((r) => (
              <tr key={r.who + r.when}>
                <td style={cell}>{r.who}</td>
                <td style={cell}>{r.when}</td>
                <td style={{ ...cell, fontWeight: 600 }}>{r.refund}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <P>{TABLE_NOTE}</P>
      <P>
        <span data-afa-refund-example>{BUY_IN_EXAMPLE.join(" ")}</span>
      </P>

      <H2 id="who-pays">4. Who pays the refund, and when</H2>
      <UL>
        {whoPaysLines(f).map((l) => (
          <LI key={l}>{l}</LI>
        ))}
      </UL>

      <H2 id="how-to-cancel">5. How to cancel</H2>
      <P>
        Log in, open <strong>My Tickets</strong> (for tickets) or the booking in your dashboard (for venue and artist
        bookings) and select <strong>Cancel</strong>. The cancellation is recorded with its date.
      </P>

      <H2 id="what-afa-does">6. What AforAudience does</H2>
      <UL>
        <LI>Keeps the in-app record of each booking, its dates and its cancellation.</LI>
        <LI>Can mediate between the parties if there is a disagreement.</LI>
        <LI>May restrict accounts that repeatedly cancel late or don&apos;t refund an advance that is due.</LI>
      </UL>

      <H2 id="contact">7. Contact</H2>
      <P>
        Questions about a refund or a cancellation, or if you need the in-app record of a booking:{" "}
        <a href="mailto:info@aforaudience.com">info@aforaudience.com</a>. See also our{" "}
        <Link href="/terms/">Terms of Service</Link> and the <Link href="/contact/">Contact</Link> page.
      </P>
    </LegalDocLayout>
  )
}
