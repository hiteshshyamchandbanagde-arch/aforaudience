import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { serverFlags } from "./helpers/flags";
import { useRuleViewport } from "./helpers/viewports";
import { DIRECT_PAY_FULL_REFUND_MIN_DAYS } from "../src/lib/direct-pay-terms";
import { REFUND_DUE_AFTER_DAYS, REFUND_FULL_MIN_DAYS } from "../src/lib/refund-rule";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * L1 (8 Nov 2026) - legal pages for Razorpay website verification.
 * Terms and Privacy had <Placeholder>s ("once registered", "to be
 * finalized") where the operating company belonged, and there was no
 * Refund or Contact page. Each page must now load, name Shyamkasturi
 * Productions Private Limited and carry no placeholder text; the refund
 * page states the same day tiers the refund API uses (refund-policy.ts).
 * 12 Nov 2026: AFA processes no payments, so the refund page now states
 * the direct-pay 15-day standard term (direct-pay-terms.ts) and no online
 * tiers; the online tiers stay dormant in refund-policy.ts.
 * 25 Dec 2026 (one 7-day rule, part B): the page states the 7-day rule
 * from refund-rule.ts, an "In short" box and a three-row table.
 *
 * Guest; nothing is written. At 390 and 1440 (one project each).
 */

const COMPANY = "Shyamkasturi Productions Private Limited";
// L2b (8 Nov 2026): the "Draft — pending legal review ... once the company is
// formally registered" banner was false once the company was registered.
const PLACEHOLDER_TEXT =
  /to be finalized|once registered|placeholder|to be set on publish|to be defined|pending legal review|formally registered/i;
const PAGES = ["/terms/", "/privacy/", "/refund-policy/", "/contact/"];
// The sticky site header, chat button and Vercel toolbar float over the
// content box depending on scroll; they are not part of the page under test.
// nextjs-portal: the dev-server badge (only on a local `next dev`, never on a preview).
const HIDE_OVERLAYS = "header, nav, .afa-support-chat-btn, vercel-live-feedback, nextjs-portal { visibility: hidden !important; }";

test.use({ storageState: { cookies: [], origins: [] } });

for (const path of PAGES) {
  test(`${path} loads, names the company and has no placeholder text`, async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const res = await page.goto(path);
    expect(res?.status(), `${path} status`).toBe(200);
    const body = page.locator("main");
    await expect(body).toContainText(COMPANY);
    expect(await body.innerText()).not.toMatch(PLACEHOLDER_TEXT);
  });
}

test("contact page shows the support email, address and grievance officer", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/contact/");
  await expect(page.locator('a[href="mailto:info@aforaudience.com"]').first()).toBeVisible();
  await expect(page.locator('a[href="tel:+919225139690"]').first()).toBeVisible();
  await expect(page.locator("address").first()).toContainText("Ravet, Haveli, Pune 412101");
  await expect(page.locator("main")).toContainText("Shyamchand Bangade");
  await expect(page.locator('main a[href="/refund-policy/"]')).toBeVisible();
  await page.addStyleTag({ content: HIDE_OVERLAYS });
  const content = page.locator("h1").locator("xpath=..");
  await expect(content).toHaveScreenshot(`contact-${isMobile ? 390 : 1440}.png`, {
    animations: "disabled",
    maxDiffPixelRatio: 0.02,
  });
});

// Part B of the one 7-day refund rule (25 Dec 2026) - changed test: the page
// was rewritten by the dispatch (old: "standard term ... as agreed between the
// parties", "charges no fee and processes no payments"). The new page reads
// the days from refund-rule.ts and the payment types from the flags.
// 25 Dec 2026 (test corrections): the payment flags (FLAG_RAZORPAY_CONNECT,
// FLAG_AUDIENCE_UPI) are set in Vercel for the qa branch only, so a branch
// preview shows the version without online payments. Both refund-page tests
// read the target's real state (e2e/helpers/flags.ts) and assert the full text
// of THAT state; the pictures are named per state (-online / -offline).

type RefundPageState = { online: boolean; audienceUpi: boolean; name: "online" | "offline" };

/** The state the target's /refund-policy/ renders (page.tsx readFlags). */
async function refundPageState(request: APIRequestContext): Promise<RefundPageState> {
  const f = await serverFlags(request);
  // online = FLAG_RAZORPAY_CONNECT or the Paid bookings switch (page.tsx).
  // The orchestrator stops a run when the switch is ON, so it is OFF here;
  // read it anyway so a wrong state can never pass.
  const res = await request.get("/api/platform-settings/paid-bookings/");
  expect(res.status(), "/api/platform-settings/paid-bookings/ status").toBe(200);
  const paid = (await res.json()).paidBookingsEnabled;
  expect(typeof paid, "paidBookingsEnabled is a boolean").toBe("boolean");
  const online = f.razorpayConnect || paid === true;
  // Only the two states the dispatch defines have pictures: qa (both ON) and
  // a branch preview (both OFF). A mixed state fails here, it never skips.
  expect(online === f.audienceUpi, `payment flags agree (online ${online}, audience UPI ${f.audienceUpi})`).toBe(true);
  return { online, audienceUpi: f.audienceUpi, name: online ? "online" : "offline" };
}

test("refund page: In short box, the 7-day table, and the rule from refund-rule.ts", async ({ page, isMobile, request }) => {
  await useRuleViewport(page, isMobile);
  const state = await refundPageState(request);
  await page.goto("/refund-policy/");
  const main = page.locator("main");
  const d = REFUND_FULL_MIN_DAYS;
  const box = main.locator("[data-afa-refund-in-short]");
  await expect(box.getByRole("heading", { name: "In short" })).toBeVisible();
  // Batch 4 D item 1 (owner: ok, 25 Dec 2026) - changed test: the box was one
  // block ("If you cancel 7 days or more ... you get a full refund. ...");
  // now one short line per case, the case in bold, the fee note under it.
  const lines = box.locator("[data-afa-refund-in-short-line]");
  await expect(lines).toHaveText([
    `You cancel ${d} days or more before the show: you get your money back.`,
    "You cancel later: no refund.",
    "The other side cancels: you get everything back.",
  ]);
  await expect(lines.locator("strong")).toHaveText([`You cancel ${d} days or more before the show:`, "You cancel later:", "The other side cancels:"]);
  // ON: the fee note under the lines; OFF: there is no fee, so no note.
  const feeNote = box.locator("[data-afa-refund-in-short-fee]");
  if (state.online) await expect(feeNote).toHaveText("Tickets: if you cancel, the AforAudience fee is not refunded.");
  else await expect(feeNote).toHaveCount(0);
  await expect(box).toContainText("This is a summary. The sections below are the full policy.");
  await expect(main).toContainText("Last updated: 25 December 2026");
  // Section 3: a real table, three rows.
  const table = main.locator("[data-afa-refund-table]");
  await expect(table.locator("thead th")).toHaveText(["Who cancels", "When", "Refund"]);
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.locator("tbody tr").nth(0)).toContainText(`The one who paid${d} days or more before the showFull refund`);
  await expect(table.locator("tbody tr").nth(1)).toContainText(`The one who paidLess than ${d} days before the showNo refund`);
  await expect(table.locator("tbody tr").nth(2)).toContainText("The one who was paidAny timeFull refund");
  await expect(main).toContainText(`Days are calendar days in India time. Exactly ${d} days before counts as full.`);
  await expect(main.locator("[data-afa-refund-example]")).toHaveText(
    "Example: an artist pays a ₹500 buy-in. Withdraws 10 days before: refunded. Withdraws 3 days before: not refunded. The organiser cancels: always refunded.",
  );
  // The anchors other pages link to still exist.
  for (const id of ["no-payments", "audience-cancels", "organiser-cancels", "event-changed", "standard-term", "what-afa-does", "how-to-cancel", "contact"]) {
    await expect(main.locator(`#${id}`), `#${id}`).toHaveCount(1);
  }
  // Batch 4 D item 2 (25 Dec 2026) - changed test: section 2 is the plain text
  // (was "keep the ticket or take a full refund, fee included").
  const changes = main.locator("[data-afa-refund-show-change]");
  await expect(changes).toHaveText([
    state.online ? "If the show is cancelled, you get everything back, including the AforAudience fee." : "If the show is cancelled, you get everything back.",
    "If the date, venue or city changes, or the show starts more than 45 minutes later, you choose: keep your booking, or cancel and get everything back. You can cancel until 24 hours before the new start. If the change comes in the last 48 hours, you can cancel until the show starts. If you do nothing, your booking stays. This is the same for artists in the lineup.",
  ]);
  await expect(main.locator("#event-changed")).toContainText("keep your booking, or cancel and get everything back");
  // No old rule anywhere on the page.
  const text = await main.innerText();
  expect(text).not.toContain("50%");
  expect(text).not.toMatch(/as agreed/i);
  expect(text).not.toMatch(/\b(14|15) days\b/);
  if (!state.online) expect(text, "OFF: no fee is named").not.toContain("AforAudience fee");
  // No sideways scroll (390 is the phone check).
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const tableBox = await table.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(tableBox!.x + tableBox!.width).toBeLessThanOrEqual(vw);
  // Pictures of the box and the table (isolated: no other page content in them).
  // The box and the page differ per state; the table is the same in both.
  const size = isMobile ? 390 : 1440;
  await expectIsolatedShot(box, `refund-policy-in-short-${state.name}-${size}.png`, { animations: "disabled", ...(isMobile ? {} : { grayscaleText: true }) });
  await expectIsolatedShot(table, `refund-policy-table-${size}.png`, { animations: "disabled", ...(isMobile ? {} : { grayscaleText: true }) });
  await page.addStyleTag({ content: HIDE_OVERLAYS });
  const content = page.locator("h1").locator("xpath=..");
  await expect(content).toHaveScreenshot(`refund-policy-${state.name}-${size}.png`, {
    animations: "disabled",
    maxDiffPixelRatio: 0.02,
  });
});

// 25 Dec 2026 (test corrections) - changed test: was "follow the QA flags
// (online ON)" and asserted only the ON text, so it failed on every branch
// preview (flags OFF there). Now it asserts the full text of the target's state.
test("refund page: payment types follow the target's flags and say who pays back", async ({ page, isMobile, request }) => {
  await useRuleViewport(page, isMobile);
  const state = await refundPageState(request);
  await page.goto("/refund-policy/");
  const main = page.locator("main");
  const payments = main.locator("[data-afa-refund-payments]");
  const d = REFUND_FULL_MIN_DAYS;
  const online = [
    "Some payments can be made online. An online payment goes straight into the account of the person being paid (the organiser, venue owner or artist), never to AforAudience.",
    `Paid online: cancel ${d} days or more before the show and the ticket price is refunded. Later, it is not.`,
    "Online: started automatically, usually 5 to 7 working days.",
  ];
  const upi = [
    "Some shows let you pay the organiser by UPI before the show.",
    `Paid by UPI to the organiser: the same rule. Cancel ${d} days or more before the show and the organiser pays the ticket price back. Later, there is no refund.`,
  ];
  const fee = "The AforAudience fee is not refunded when you cancel.";
  if (state.online) {
    // ON (qa): the online and UPI lines and the fee sentence; never "processes no payments".
    await expect(payments).toHaveText(`${online[0]} ${upi[0]} Other payments are made directly between the people involved, by cash, UPI or bank transfer.`);
    await expect(payments).not.toContainText("processes no payments");
    for (const l of [...online.slice(1), ...upi.slice(1), fee]) await expect(main, l).toContainText(l);
  } else {
    // OFF (branch previews): "processes no payments", and no online or UPI payment, no fee.
    await expect(payments).toHaveText(
      "AforAudience charges no fee and processes no payments. Every payment (tickets paid at the door, venue hire, artist fees and buy-ins) is made directly between the people involved, by cash, UPI or bank transfer.",
    );
    const text = await main.innerText();
    for (const l of [...online, ...upi, fee]) expect(text, `OFF: not "${l}"`).not.toContain(l);
    expect(text, "OFF: no online payment is named").not.toMatch(/online/i);
    expect(text, "OFF: no UPI payment to the organiser is named").not.toMatch(/UPI (to|before)|organiser by UPI/i);
    expect(text, "OFF: no AforAudience fee is named").not.toMatch(/AforAudience fee/i);
  }
  // Who pays back: the same in both states (plus the online line when ON, checked above).
  await expect(main).toContainText("AforAudience never holds the money. The person who received it pays it back.");
  await expect(main).toContainText(`Cash or UPI: within ${REFUND_DUE_AFTER_DAYS} days of the cancellation.`);
  await expect(main).toContainText("An artist fee is repaid directly by the artist.");
});

test("terms links its refund section to /refund-policy/", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/terms/");
  await expect(page.locator('main a[href="/refund-policy/"]')).toBeVisible();
});

test("terms refund bullet states the one 7-day rule, not the online tiers", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/terms/");
  const bullet = page.locator("main li").filter({ hasText: "Refunds and cancellations:" });
  // Part B (25 Dec 2026) - changed expectation: the one 7-day rule replaces
  // "cancelled 7 days or more before the booked date, any advance is refunded in full ... as agreed".
  await expect(bullet).toContainText(
    `if you cancel ${DIRECT_PAY_FULL_REFUND_MIN_DAYS} days or more before the show, you get a full refund; if you cancel later, there is no refund; if the other side cancels, you always get a full refund.`,
  );
  await expect(bullet).not.toContainText("as agreed");
  await expect(bullet).not.toContainText("how far ahead of the show");
});

/**
 * D4 (8 Nov 2026) - launch moves no money through AFA. Priced shows are Pay
 * at entry and Organiser<->Venue Owner / Organiser<->Artist deals are paid
 * directly between the parties. Terms and Refund policy described only
 * online payment and a booking fee; they must now cover both.
 */
test("terms cover pay at entry and direct payments between users", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/terms/");
  const main = page.locator("main");
  await expect(main).toContainText("Direct payments between users");
  await expect(main).toContainText("pay the Organiser directly at the venue");
});

test("refund page covers pay at the door", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.goto("/refund-policy/");
  const main = page.locator("main");
  // Part B (25 Dec 2026) - changed expectation: the dispatch's wording is
  // "Free or pay at the door: nothing is paid in advance" (was "free or pay
  // at entry, so nothing is paid in advance").
  await expect(main).toContainText("Free or pay at the door: nothing is paid in advance, so there is nothing to refund.");
});
