# CC dispatch: branded email template, step 1 (shell + verify + reset + inquiry escaping)

> **Create branch `feat/email-template-1` from `origin/qa`.** Small chunks, commit + push after each. 60-min limit. **Commit nothing named cc-autopilot-status.md; write it per the workflow.** Read `docs/testing-rules.md`, `docs/design.md` (email section, if any), `src/lib/email.ts` and `src/lib/design-tokens*.ts` first.

## Why (Hitesh, 29 Nov)
First real prod sign-up: the verification email passed SPF, DKIM, DMARC and compauth, but Outlook still put it in Junk (SCL 5). The cause is content and reputation: three bare lines and a link, no brand, no sender identity, and an apex link that redirects twice. Hitesh approved the design chat mocked up: `docs/email/verify-email-mock.html` (committed alongside this dispatch; screenshot reference only, **not** the implementation).

## Build
1. **`src/lib/email-layout.ts` (new, pure, no I/O)**: `renderEmailLayout({ preheader, heading, bodyHtml, cta?: { label, url }, finePrint?: string, reason: string }, colors)` returns a full email-safe HTML document, matching the mock:
   - 600px table layout, inline styles only, `role="presentation"` tables, `<meta name="color-scheme" content="light only">`.
   - Hidden preheader div.
   - Dark header: `https://www.aforaudience.com/icon-192x192.png` (36x36, alt "AforAudience") + live-text wordmark (orange `A` = existing `LOGO_A`) + "WHERE ART FINDS ITS CROWD".
   - White body: serif heading, body HTML, **table-based pill button** (renders in Outlook), then "Button not working? Copy this link…" with the URL as visible text, then a rule and `finePrint`.
   - Footer exactly: "**AforAudience** is a product of **Shyamkasturi Productions Private Limited**" / "Ravet, Pune, Maharashtra 412101, India · CIN U59111PN2026PTC258638" / "Questions? Write to info@aforaudience.com" / `reason` / links aforaudience.com · Privacy (`/privacy/`) · Terms (`/terms/`). Footer links are absolute `https://www.aforaudience.com/...` with trailing slashes.
   - Colours from `emailColors()` design tokens (existing pattern); any unavoidable literal needs the existing `token-ok(...)` justification comment. Design Token Check must stay green, ratchet must not go up.
   - `renderEmailText(...)`: a matching plain-text version (heading, body text, URL, fine print, footer).
2. **`emailLinkUrl(path, params)` helper**: builds `${NEXT_PUBLIC_APP_URL}/<path>/?…` **with the trailing slash** (next.config `trailingSlash: true` → no 308), and rewrites a bare-apex base `https://aforaudience.com` to `https://www.aforaudience.com` (apex → www is a second 308). Use it in `register/route.ts` and `forgot-password/route.ts`. Do not change any env var.
3. **Verification email**: `sendEmailVerificationEmail(to, verifyUrl, firstName?)`. Register route passes the first word of the user's name/displayName if it has one. Subject stays "Verify your AforAudience email". Heading "Confirm your email, {firstName}" (or "Confirm your email" with no name). Body: "Welcome to AforAudience, Pune's home for live comedy, theatre, music, poetry and dance." + "Please confirm that **{email}** is your email address, so we can send you tickets, booking updates and account alerts." CTA "Confirm my email". Fine print: "This link expires in 24 hours. You can keep using your account in the meantime. Didn't sign up? You can safely ignore this email and no account changes will be made." Reason: "You're receiving this one-time email because an AforAudience account was created with this address." Preheader: "One tap to confirm your email and finish setting up your AforAudience account."
4. **Password reset email**: same layout. Heading "Reset your password". Body: "We received a request to reset the password for **{email}**." CTA "Reset password". Fine print: "This link expires in 1 hour. If you didn't ask for this, ignore this email and your password stays the same." Reason: "You're receiving this because a password reset was requested for your AforAudience account."
5. **Both**: pass `text:` (plain-text part) to `resend.emails.send` as well as `html:`. Keep `from`, `replyTo`, suppression and the no-API-key fallback exactly as they are.
6. **Corporate inquiry email (security fix, keep its look)**: it interpolates user input (`companyName`, `contactName`, `message`, …) into HTML unescaped. Run every interpolated value through the existing `escapeHtml`, including the subject's company name only if Resend needs it (subject is plain text, no escaping there). No restyle in this dispatch.
7. Do **not** touch the ticket email in this dispatch (step 2 later).

## Tests (T1)
`scripts/email-layout.test.ts`: footer contains the legal-entity line, CIN and info@; CTA URL appears both in the button and as visible text; preheader present; heading escapes `<script>`; `emailLinkUrl` adds the trailing slash and rewrites apex→www but leaves `https://qa.aforaudience.com` alone; plain-text version contains the URL. `scripts/corporate-inquiry-email.test.ts`: a `<b>`/`<script>` in companyName/message comes out escaped (fails on `origin/qa`, passes on the branch). Export pure render functions so tests need no network. tsc, eslint, all `scripts/*.test.ts` green.

## Finish
Status file: files changed, before/after of the verification HTML (first 40 lines), tests added with pass/fail on origin/qa vs branch, pushed head. **Human check (Hitesh):** sign up on QA with a real Outlook and a real Gmail address, then check the email lands in Inbox, the logo shows, the button works on phone and desktop.
