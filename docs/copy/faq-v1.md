# FAQ page — copy v1 (APPROVED by Hitesh 22 Dec 2026: "build as drafted"; he tweaks wording after)
Route: **/help** (alias /faq). Placement: footer "Help & FAQ" (every page) · Profile → "Help & FAQ" row · chat widget first quick link · install/notifications prompt "How?" link → #alerts · sign-in page "Trouble signing in?" → #login · booking/request forms "Cancellation & payment rules" → #booking / #organisers. Each section has an anchor id. English first; other locales get the same text (translated) in later commits. Items marked [?] are fact checks for CC — resolve in code, report, and adjust the copy only as the fact requires.

## Alerts & the app  (#alerts)
**How do I get alerts on Android?**
Open aforaudience.com in Chrome → tap **Install** (or ⋮ → Add to Home screen) → open AforAudience from the new icon → tap **Allow** when asked about notifications.

**How do I get alerts on iPhone?**
iPhone only sends website alerts from an installed app (iOS 16.4 or newer).
1. Open aforaudience.com in **Safari**.
2. Tap **Share** (square with arrow) → **Add to Home Screen** → **Add**.
3. Open AforAudience **from the new icon** on your home screen.
4. Sign in and tap **Allow** when asked about notifications.

**Alerts arrive late or not at all.**
Some phones (OnePlus, Xiaomi, Redmi, Realme, Oppo, Vivo) pause apps to save battery. Go to Settings → Apps → Chrome → Battery → **Unrestricted**, and check that notifications for AforAudience are allowed. Alerts work per phone: allow them on each device you use.

## Booking & tickets  (#booking)
**How do I book a show?**
Open the event → choose seats → **Reserve**. You can book up to 4 seats at a time.

**What does "Pay at entry" mean?**
Your seat is reserved on AforAudience; you pay the organiser at the venue in cash or UPI. AforAudience does not collect this money.

**Can I pay online?**
Online payment is coming soon. For now, shows are free or pay at entry.

**Where is my ticket?**
In **Tickets** (bottom bar) and in your email. Show the QR code at the entrance — it is scanned at check-in.

**How do I cancel?**
Each organiser sets the cancellation rules for their show — you'll find them on the event page. If the show allows it, open the booking in **Tickets** → Cancel. For pay-at-entry bookings you haven't paid anything. General terms: [Refund & Cancellation policy](/refund-policy).

**What if the date, time, city or venue changes?**
If the show moves by 30 minutes or more (a new date included), moves to another city or venue, or loses its venue, you can keep your ticket or get a **full refund, booking fee included**. Your ticket card in **Tickets** shows both options and the deadline: 24 hours before the new start, or the new start itself if the change was made later than that. Doing nothing keeps your ticket. For a free or pay-at-entry ticket, tap **Can't make it** to free your seats. A smaller time change is only a notice.
If no new venue is confirmed in time, the show is cancelled automatically and everything paid is refunded in full.
(Added 23 Dec 2026, B4 part 2 - rule decided by Hitesh.)

## For artists  (#artists)
**How do I perform at a show?**
Apply as an Artist from your Profile. Once approved, open **Events → gigs** and apply to a show. The organiser approves you, and you appear in the lineup.

**What do Free, Paid and Buy-in mean?**
**Free / Exposure** — no fee either way. **Paid** — the organiser pays you. **Buy-in** — you pay the organiser to perform. The amount is shown before you apply. Payments are made directly between you and the organiser.

**Does AforAudience take a commission?**
No. Artists pay **0% commission**. [?] PlatformSettings has performerSlotCommissionRate 0.08 + ticketCommissionRate 0.08 (QA) — check whether anything charges/shows them; report. Do NOT change settings; if something would charge artists, flag it in the status file and keep this line.

**What is a "+1" / supporter?**
Some shows ask each artist to bring a set number of audience members who book a seat to support them. An artist's own +1 always gets in free.

## For organisers & venue owners  (#organisers)
**How do I become an organiser or venue owner?**
Go to Profile → apply as Organiser or Venue Owner. You need a mobile number on your account. Our team reviews every application and you'll get an alert when it's done.

**How do venue payments work?**
The organiser pays the venue owner **directly** — by UPI or cash. If paying by UPI, enter the transaction ID (UTR) so the owner can check it in their bank app. The owner confirms once the money arrives, and the booking is confirmed. AforAudience does not hold any money.

**Who decides the payment deadline and cancellation rules?**
Whoever receives the money. For venue bookings, the venue owner sets how long the organiser has to pay after a request is accepted, and the venue's cancellation rules. For shows, the organiser sets the audience cancellation rules. (Owner-set payment deadline is being built; until it ships the deadline is 48 hours after acceptance — CC: phrase it so it stays true either way, e.g. "the venue owner's payment deadline is shown on the request".)

## Login help  (#login)
**How can I sign in?**
With Google, with your email and password, or with your username / login code. Your login code is shown on your Profile.

**I forgot my password.**
On the sign-in page tap **Forgot password** and follow the email.

**I'm not getting the SMS code.**
Wait a minute and tap Resend. Check the number is correct (+91, 10 digits).

## Still need help?  (#contact)
Tap the **chat** button at the bottom right, or visit our [Contact](/contact) page.
