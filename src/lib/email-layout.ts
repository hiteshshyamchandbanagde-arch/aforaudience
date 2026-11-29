// Branded email layout, step 1 (29 Nov 2026). Pure: no I/O, no Prisma, so
// scripts/email-layout.test.ts can render it without a database. The design
// is docs/email/verify-email-mock.html (approved by Hitesh): a 600px
// table layout with inline styles only, so it renders in Outlook desktop.
//
// Colours come from the design tokens (resolved server-side by
// emailLayoutColors() in email.ts) and are passed in as concrete values:
// email clients can't read CSS custom properties.
import { textSafeColor } from "@/lib/design-tokens"

// The coloured "A" of the wordmark is the logo and keeps its own value.
export const LOGO_A = "#C8441A" // token-ok(hex-color-literal): logo, fixed by design

export const EMAIL_SITE = "https://www.aforaudience.com"
export const EMAIL_LOGO_URL = `${EMAIL_SITE}/icon-192x192.png`

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

// Links in emails go straight to their final URL: next.config has
// trailingSlash: true (a path without the slash is a 308), and the bare
// apex redirects to www (a second 308). Redirect chains in a mail's links
// are a spam signal, so both are resolved here.
export function emailLinkUrl(
  path: string,
  params?: Record<string, string>,
  base: string = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
): string {
  let origin = base.replace(/\/+$/, "")
  if (/^https?:\/\/aforaudience\.com$/i.test(origin)) origin = EMAIL_SITE
  const cleanPath = path.replace(/^\/+|\/+$/g, "")
  const query = params && Object.keys(params).length ? `?${new URLSearchParams(params).toString()}` : ""
  return `${origin}/${cleanPath ? `${cleanPath}/` : ""}${query}`
}

export const EMAIL_LAYOUT_TOKENS = [
  "--afa-ink",
  "--afa-cream",
  "--afa-white",
  "--afa-amber",
  "--afa-taupe",
  "--afa-fill-solid",
  "--afa-on-fill-solid",
] as const

// Every small text colour goes through textSafeColor against the ground it
// sits on, so it holds 4.5:1 even after an admin colour edit.
export function emailLayoutColorsFrom(c: Record<(typeof EMAIL_LAYOUT_TOKENS)[number], string>) {
  const page = c["--afa-cream"]
  const body = c["--afa-white"]
  const header = c["--afa-ink"]
  return {
    page,
    header,
    headerText: c["--afa-cream"],
    tagline: textSafeColor(c["--afa-amber"], header),
    body,
    ink: c["--afa-ink"],
    button: c["--afa-fill-solid"],
    buttonText: textSafeColor(c["--afa-on-fill-solid"], c["--afa-fill-solid"]),
    link: textSafeColor(c["--afa-fill-solid"], body),
    muted: textSafeColor(c["--afa-taupe"], body),
    rule: c["--afa-cream"],
    footer: page,
    footerText: textSafeColor(c["--afa-taupe"], page),
    footerLink: textSafeColor(c["--afa-fill-solid"], page),
  }
}
export type EmailLayoutColors = ReturnType<typeof emailLayoutColorsFrom>

export type EmailLayoutInput = {
  subject: string
  preheader: string
  heading: string
  // Trusted HTML built by the caller (every user value already escaped).
  bodyHtml: string
  // The same body as plain-text paragraphs, for the text/plain part.
  bodyText: string[]
  cta?: { label: string; url: string }
  // Plain text; each line becomes its own line in the mail.
  finePrint?: string
  // Plain text: why the recipient got this mail.
  reason: string
}

const SANS = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const SERIF = "Georgia, 'Times New Roman', serif"

export const FOOTER_ENTITY = "Shyamkasturi Productions Private Limited"
export const FOOTER_ADDRESS = "Ravet, Pune, Maharashtra 412101, India"
export const FOOTER_CIN = "CIN U59111PN2026PTC258638"
export const FOOTER_CONTACT = "info@aforaudience.com"

function lines(s: string): string {
  return s.split("\n").map(escapeHtml).join("<br>")
}

export function renderEmailLayout(input: EmailLayoutInput, c: EmailLayoutColors): string {
  const cta = input.cta
  const url = cta ? escapeHtml(cta.url) : ""
  const button = cta
    ? `
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px;">
                <tr>
                  <td align="center" bgcolor="${c.button}" style="border-radius:999px; background:${c.button};">
                    <a href="${url}" style="display:inline-block; padding:14px 34px; font-family:${SANS}; font-size:16px; font-weight:700; color:${c.buttonText}; text-decoration:none; border-radius:999px;">${escapeHtml(cta.label)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 6px; font-size:13px; line-height:1.5; color:${c.muted};">Button not working? Copy this link into your browser:</p>
              <p style="margin:0 0 24px; font-size:13px; line-height:1.5; word-break:break-all;"><a href="${url}" style="color:${c.link};">${url}</a></p>`
    : ""
  const finePrint = input.finePrint
    ? `
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr><td style="border-top:1px solid ${c.rule}; padding-top:18px; font-size:13px; line-height:1.6; color:${c.muted};">${lines(input.finePrint)}</td></tr>
              </table>`
    : ""

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0; padding:0; background:${c.page};">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${escapeHtml(input.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.page};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:600px;">
          <tr>
            <td style="background:${c.header}; border-radius:12px 12px 0 0; padding:22px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding-right:12px; vertical-align:middle;">
                    <img src="${EMAIL_LOGO_URL}" width="36" height="36" alt="AforAudience" style="display:block; border:0; border-radius:8px;">
                  </td>
                  <td style="vertical-align:middle; font-family:${SERIF}; font-size:24px; font-weight:700; color:${c.headerText}; letter-spacing:-0.3px;"><span style="color:${LOGO_A};">A</span>forAudience</td>
                </tr>
              </table>
              <div style="font-family:'Courier New', monospace; font-size:10px; letter-spacing:2.5px; color:${c.tagline}; padding-top:8px;">WHERE ART FINDS ITS CROWD</div>
            </td>
          </tr>
          <tr>
            <td style="background:${c.body}; padding:36px 32px 28px; font-family:${SANS}; color:${c.ink};">
              <h1 style="margin:0 0 16px; font-family:${SERIF}; font-size:26px; line-height:1.25; font-weight:700; color:${c.ink};">${escapeHtml(input.heading)}</h1>
              ${input.bodyHtml}${button}${finePrint}
            </td>
          </tr>
          <tr>
            <td style="background:${c.footer}; border-radius:0 0 12px 12px; padding:22px 32px 26px; font-family:${SANS}; font-size:12px; line-height:1.6; color:${c.footerText};">
              <strong style="color:${c.ink};">AforAudience</strong> is a product of <strong style="color:${c.ink};">${FOOTER_ENTITY}</strong><br>
              ${FOOTER_ADDRESS} &middot; ${FOOTER_CIN}<br>
              Questions? Write to <a href="mailto:${FOOTER_CONTACT}" style="color:${c.footerLink};">${FOOTER_CONTACT}</a><br><br>
              ${escapeHtml(input.reason)}<br>
              <a href="${EMAIL_SITE}/" style="color:${c.footerText};">aforaudience.com</a> &middot;
              <a href="${EMAIL_SITE}/privacy/" style="color:${c.footerText};">Privacy</a> &middot;
              <a href="${EMAIL_SITE}/terms/" style="color:${c.footerText};">Terms</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

export function renderEmailText(input: EmailLayoutInput): string {
  const parts: string[] = ["AforAudience", "", input.heading, "", ...input.bodyText.flatMap((p) => [p, ""])]
  if (input.cta) parts.push(`${input.cta.label}: ${input.cta.url}`, "")
  if (input.finePrint) parts.push(input.finePrint, "")
  parts.push(
    "--",
    `AforAudience is a product of ${FOOTER_ENTITY}`,
    `${FOOTER_ADDRESS} · ${FOOTER_CIN}`,
    `Questions? Write to ${FOOTER_CONTACT}`,
    "",
    input.reason,
    `${EMAIL_SITE}/ · Privacy: ${EMAIL_SITE}/privacy/ · Terms: ${EMAIL_SITE}/terms/`
  )
  return parts.join("\n") + "\n"
}

// --- the mails built on the layout ------------------------------------------

const P = (c: EmailLayoutColors, last = false) =>
  `margin:0 0 ${last ? 26 : 14}px; font-size:16px; line-height:1.6; color:${c.ink};`

export function renderVerificationEmail(to: string, verifyUrl: string, firstName: string | null | undefined, c: EmailLayoutColors) {
  const name = firstName?.trim()
  const welcome = "Welcome to AforAudience, Pune's home for live comedy, theatre, music, poetry and dance."
  const confirm = (email: string) =>
    `Please confirm that ${email} is your email address, so we can send you tickets, booking updates and account alerts.`
  const content: EmailLayoutInput = {
    subject: "Verify your AforAudience email",
    preheader: "One tap to confirm your email and finish setting up your AforAudience account.",
    heading: name ? `Confirm your email, ${name}` : "Confirm your email",
    bodyHtml: `<p style="${P(c)}">${escapeHtml(welcome)}</p>
              <p style="${P(c, true)}">${confirm(`<strong>${escapeHtml(to)}</strong>`)}</p>`,
    bodyText: [welcome, confirm(to)],
    cta: { label: "Confirm my email", url: verifyUrl },
    finePrint:
      "This link expires in 24 hours. You can keep using your account in the meantime.\nDidn't sign up? You can safely ignore this email and no account changes will be made.",
    reason: "You're receiving this one-time email because an AforAudience account was created with this address.",
  }
  return { subject: content.subject, html: renderEmailLayout(content, c), text: renderEmailText(content) }
}

export function renderPasswordResetEmail(to: string, resetUrl: string, c: EmailLayoutColors) {
  const content: EmailLayoutInput = {
    subject: "Reset your AforAudience password",
    preheader: "Use this link to choose a new password for your AforAudience account.",
    heading: "Reset your password",
    bodyHtml: `<p style="${P(c, true)}">We received a request to reset the password for <strong>${escapeHtml(to)}</strong>.</p>`,
    bodyText: [`We received a request to reset the password for ${to}.`],
    cta: { label: "Reset password", url: resetUrl },
    finePrint: "This link expires in 1 hour. If you didn't ask for this, ignore this email and your password stays the same.",
    reason: "You're receiving this because a password reset was requested for your AforAudience account.",
  }
  return { subject: content.subject, html: renderEmailLayout(content, c), text: renderEmailText(content) }
}

// FEAT-2608-046 corporate inquiry mail, unchanged look. Every value in it is
// user input from the public inquiry form, so each one is escaped
// (29 Nov 2026: it was interpolated raw, letting a sender inject HTML into
// the artist's inbox). The subject is plain text and needs no escaping.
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
  return `New corporate booking inquiry from ${inquiry.companyName}`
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

// The verification mail greets by first name: the first word of
// displayName, falling back to the username (the app-wide
// displayName ?? name rule, design.md L4). Null when neither has one.
export function emailFirstName(displayName: string | null | undefined, name?: string | null): string | null {
  const source = displayName?.trim() || name?.trim() || ""
  return source.split(/\s+/)[0] || null
}
