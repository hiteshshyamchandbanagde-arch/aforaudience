// Deliberately the untouched Playwright `test`, not helpers/test: this is
// the one spec that meets the app as a first-time visitor, with none of the
// first-visit state pre-set (see helpers/first-visit.ts).
import { test, expect } from "@playwright/test";
import { registerTestAudience } from "./helpers/auth";
import { openEventFromListing, pickAvailableSeat } from "./helpers/events";
import { PAE_SEATS_EVENT_TITLE } from "./helpers/pay-at-entry-fixture";
import { deleteRegisteredTestUsers } from "./helpers/cleanup";

/**
 * A brand-new visitor's whole first run, on a NUMBERED venue event
 * (the pay-at-entry fixture, helpers/pay-at-entry-fixture.ts):
 *
 *   intro splash -> register -> phone OTP (signs in, run C item 2) ->
 *   welcome sequence -> browse -> pick a seat -> reserve (pay at entry).
 *
 * Auth + phone verification use the real on-screen QA dev-OTP mechanism
 * (OTP_PROVIDER=mock) - the actual code the app generated, read off the DOM
 * instead of by eye, not a bypass (see helpers/auth.ts).
 *
 * This is the only spec that registers an account. Every account it creates
 * is deleted in afterAll, by its unique email (helpers/cleanup.ts).
 *
 * 5 Dec 2026: Paid bookings is OFF on QA (QA mirrors prod, decision 1 Dec),
 * so the online-paid "Jaipur Mic Gala 100" has no seat link and no
 * checkout. The run now ends the way a booking ends on prod today: the seat
 * and its amount are on the seat page, Reserve confirms it, and the
 * "You're in – 1 seat" screen names the seat. The booking goes with the account
 * in afterAll; global-setup also sweeps the fixture's stray bookings.
 */

const registeredEmails: string[] = [];

test.afterAll(async () => {
  await deleteRegisteredTestUsers(registeredEmails);
});

// 13 Dec 2026: the arch-A new logo is the default and its LogoIntro
// replaces this old typewriter splash (new-logo-preview.spec.ts covers it
// and checks the old splash stays hidden with no flag). The old splash is
// still the ?newlogo=0 fallback, so it is checked there.
test("first visit (?newlogo=0 fallback): the old intro splash plays once, then gets out of the way", async ({ page }) => {
  await page.goto("/?newlogo=0");
  const splash = page.locator("#intro-splash");
  await expect(splash).toBeVisible();
  // ~2.5 s of animation, then display:none - nothing may stay on top of the page.
  await expect(splash).toBeHidden();
  await expect(page.getByRole("link", { name: /find tonight's show/i })).toBeVisible();

  // Same tab, second load: the splash does not play again.
  await page.reload();
  await expect(splash).toBeHidden();
});

test("new audience member registers, verifies (signed in by the code), passes the welcome sequence, picks a seat and reserves it", async ({
  page,
  isMobile,
}) => {
  await test.step("Register and verify the phone with the QA dev OTP: signed in, no second code", async () => {
    await registerTestAudience(page, (created) => registeredEmails.push(created.email));
  });

  await test.step("Welcome sequence: shown once, every step has a way through", async () => {
    await expect(page.getByRole("heading", { name: /welcome to aforaudience/i })).toBeVisible();
    await page.getByRole("button", { name: /^get started$/i }).click();

    // Run C item 3 - registration already verified the phone, so the
    // Verify phone step is skipped altogether.
    await expect(page.getByRole("heading", { name: /verify your phone/i })).toBeHidden();

    // Step 3 (notifications) only shows when the browser can still be
    // asked; it steps itself over otherwise. Either way step 4 follows.
    const allSet = page.getByRole("heading", { name: /you're all set/i });
    const notNow = page.getByRole("button", { name: /^not now$/i });
    await expect(allSet.or(notNow).first()).toBeVisible();
    if (!(await allSet.isVisible())) await notNow.click();
    await expect(allSet).toBeVisible();

    await page.getByRole("button", { name: /start browsing events/i }).click();
    await expect(page).toHaveURL(/\/events\/?($|\?)/);
    await expect(page.getByRole("heading", { name: /welcome to aforaudience/i })).toBeHidden();
  });

  await test.step("The welcome sequence does not come back on the next page", async () => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /find tonight's show/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /welcome to aforaudience/i })).toBeHidden();
  });

  const seat = await test.step("Open the numbered-seat event and pick a seat", async () => {
    await openEventFromListing(page, PAE_SEATS_EVENT_TITLE, isMobile);

    // The seat map is its own page since Mobile Phase 2 (GEN-2609-004); the
    // detail page links to it. Mobile renders the link twice (in the page
    // and in the sticky bar), both to the same place. Pay at entry: "Reserve".
    await page.getByRole("link", { name: "Reserve", exact: true }).first().click();
    await expect(page).toHaveURL(/\/events\/[^/]+\/seats\/?/);

    // GEN-2610-001 item 3 - the seat comes from the seats API's
    // "available" list, not just the first priced tile on screen, so a seat
    // someone holds on QA is never picked (see pickAvailableSeat).
    return await pickAvailableSeat(page);
  });

  await test.step("Reserve (pay at entry): seat and amount on the seat page, then the booking is confirmed for that seat", async () => {
    // The amount the visitor will pay at the venue, before they commit.
    await expect(page.getByText(`₹${seat.price}`, { exact: true }).filter({ visible: true }).first()).toBeVisible();

    // The button reads "Loading..." (and is disabled) until NextAuth's
    // useSession() resolves past "loading"; a click before that used to be
    // misrouted to the sign-in sheet.
    const reserveButton = page.getByRole("button", { name: /^reserve$/i });
    await expect(reserveButton).toBeEnabled({ timeout: 15_000 });
    await reserveButton.click();

    // No checkout for pay at entry: the booking is CONFIRMED straight away
    // and the confirmation screen names the numbered seat. GEN-2612-016
    // renamed its heading "You're going" -> "You're in – 1 seat".
    await expect(page.getByRole("heading", { name: /you.re in – 1 seat/i })).toBeVisible({ timeout: 15_000 });
    // The screen is rendered once per layout (one copy hidden at 1440): take the visible one.
    await expect(page.getByText(`SEAT ${seat.label} · ROW`).filter({ visible: true }).first()).toBeVisible();
    await expect(page).not.toHaveURL(/\/checkout\//);
  });
});
