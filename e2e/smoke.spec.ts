import { test, expect } from "./helpers/test";
import { openEventFromListing } from "./helpers/events";
import { PAE_SEATS_EVENT_TITLE } from "./helpers/pay-at-entry-fixture";

/**
 * No-auth smoke tests. These need no test account and no OTP, so they're
 * the fastest signal that the site is up and the framework itself is wired
 * correctly. Good candidate to run on every PR before anything heavier.
 */

test("homepage loads and shows persona value props", async ({ page }) => {
  await page.goto("/");
  // Real title has spaces: "A for Audience — Where Art Finds Its Crowd" -
  // not "AforAudience" as one word (confirmed via a real QA run, 22 Jul).
  await expect(page).toHaveTitle(/A\s*for\s*Audience/i);
});

test("events listing renders at least one published event", async ({ page }) => {
  await page.goto("/events");
  await expect(page.locator("body")).not.toContainText(/something went wrong/i);
  // A real list, not an empty or error state: at least one event card is
  // on the page. Every card is a link holding the event title as an h3.
  await expect(page.getByRole("link").filter({ has: page.getByRole("heading", { level: 3 }) }).first()).toBeVisible();
});

// Paid bookings is OFF on QA (QA mirrors prod, decision 1 Dec 2026), so an
// online-paid event has no seat link; the numbered-seat check runs on the
// pay-at-entry fixture, whose CTA is "Reserve" (helpers/pay-at-entry-fixture.ts).
test("[GEN-2609-004] numbered-seat event detail page loads and offers seat selection", async ({ page, isMobile }) => {
  await openEventFromListing(page, PAE_SEATS_EVENT_TITLE, isMobile);
  await expect(page.getByRole("heading", { level: 1, name: PAE_SEATS_EVENT_TITLE })).toBeVisible();
  // Numbered event: the seat map lives on its own page, linked from here
  // (the seat picker itself is exercised in registration.spec.ts).
  await expect(page.getByRole("link", { name: "Reserve", exact: true }).first()).toHaveAttribute(
    "href",
    /\/events\/[^/]+\/seats\/?$/
  );
});
