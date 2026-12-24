// Batch 3 item 5 (24 Dec) - FEAT-2608-046 corporate inquiry mail, unchanged
// look. Every value in it is user input from the public inquiry form, so
// each one is escaped (it was interpolated raw, letting a sender inject HTML
// into the artist's inbox), and the subject is kept on one line. Escaping
// part taken from feat/email-template-1 (8f6c1d5a), not its new layout.
// Pure (no Prisma / Resend) so scripts/corporate-inquiry-email.test.ts runs
// without a DB.

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/** A subject is plain text on one line: line breaks (and other control characters) become spaces. */
export function oneLineSubject(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s{2,}/g, " ").trim()
}

export type CorporateInquiry = {
  companyName: string
  contactName: string
  contactEmail: string
  contactPhone: string | null
  eventType: string | null
  city: string | null
  message: string | null
}

export function corporateInquirySubject(inquiry: CorporateInquiry): string {
  return oneLineSubject(`New corporate booking inquiry from ${inquiry.companyName}`)
}

export function renderCorporateInquiryEmailHtml(artistName: string, inquiry: CorporateInquiry): string {
  const e = escapeHtml
  return `
      <p>Hi ${e(artistName)},</p>
      <p><strong>${e(inquiry.companyName)}</strong> is interested in booking you for a private/corporate event.</p>
      <ul>
        <li><strong>Contact:</strong> ${e(inquiry.contactName)} (${e(inquiry.contactEmail)}${inquiry.contactPhone ? `, ${e(inquiry.contactPhone)}` : ""})</li>
        ${inquiry.eventType ? `<li><strong>Event type:</strong> ${e(inquiry.eventType)}</li>` : ""}
        ${inquiry.city ? `<li><strong>City:</strong> ${e(inquiry.city)}</li>` : ""}
        ${inquiry.message ? `<li><strong>Message:</strong> ${e(inquiry.message)}</li>` : ""}
      </ul>
      <p>This is a direct lead, not a platform booking - reach out to them directly to discuss and confirm. You can also view all your inquiries from your AforAudience dashboard.</p>
    `
}
