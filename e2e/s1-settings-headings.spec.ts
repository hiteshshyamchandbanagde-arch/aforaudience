import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import type { Locator, Page } from "@playwright/test";

/**
 * S1 (22 Dec 2026, Hitesh's QA phone test) - settings headings and venue
 * booking copy, per role, at 390 and 1440.
 *   1. Venue owner More -> Account Settings (/dashboard/venue/edit) is headed
 *      "Account settings" (not "Edit Your Profile" / "PUBLIC PROFILE"); the
 *      public fields sit under "Public profile", UPI + the Razorpay card
 *      under "Payments". Organiser and artist Edit Profile pages keep their
 *      title, but their private UPI card now sits under "Payments" and the
 *      "This is what people see" line moves under "Public profile".
 *      Audience (/profile) has no public-profile settings page: nothing
 *      there says "This is what people see".
 *   4. Venue owner Bookings: "Revenue is gross rental income. Multi-day ..."
 *      (venue owners pay no AforAudience fee - no "platform's flat booking fee").
 *   5. The direct-pay section on the owner Bookings page and the organiser
 *      Venue Requests page reads "Venue bookings · payments".
 *
 * T8: writes no data. The Razorpay status and the direct-pay list are
 * answered by page.route; nothing is saved; persona state is never touched.
 * Screenshots go to test-results/ (described in the handoff).
 */

const BOOKING_ID = "e2e-s1-venue-vb";

function directPayItem() {
  return {
    id: BOOKING_ID,
    status: "PENDING",
    amount: 7500,
    fromDate: "2027-01-23T00:00:00.000Z",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    venue: { name: "E2E S1 Blue Room", city: "Pune" },
    organiser: { orgName: "E2E S1 Org" },
    payee: { name: "E2E S1 Owner", venueName: "E2E S1 Blue Room", upiId: "e2e-s1@upi", upiQrUrl: null },
    payOnline: null,
    paidOnline: false,
  };
}

/** a comes before b in the document. */
async function before(a: Locator, b: Locator): Promise<boolean> {
  const h = await b.elementHandle();
  return a.evaluate((x, y) => !!y && !!(x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING), h);
}

function sections(page: Page) {
  const main = page.getByRole("main");
  return {
    main,
    title: main.locator("h1[data-afa-page-title]"),
    publicProfile: main.locator('[data-afa-settings-section="public-profile"]'),
    payments: main.locator('[data-afa-settings-section="payments"]'),
  };
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  test("[S1-1] Account Settings: 'Account settings' heading, Public profile and Payments sub-headings, Razorpay under Payments", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await page.route("**/api/razorpay/oauth/status**", (route) =>
      route.fulfill({ json: { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" } })
    );
    await gotoDashboard(page, "/dashboard/venue/edit");
    const s = sections(page);
    await expect(s.title).toHaveText("Account settings");
    await expect(s.main).not.toContainText("Edit Your Profile");
    await expect(s.main).not.toContainText("This is what people see");
    await expect(s.main.getByText("Your public profile and how organisers pay you.")).toBeVisible();
    await expect(s.publicProfile).toHaveText("Public profile");
    await expect(s.payments).toHaveText("Payments");
    const upi = s.main.locator("[data-afa-upi-setting]");
    const card = page.getByTestId("rzp-connect-card");
    await expect(card).toBeVisible();
    expect(await before(s.publicProfile, s.payments), "Public profile above Payments").toBe(true);
    expect(await before(s.payments, card), "Razorpay card under Payments").toBe(true);
    expect(await before(s.payments, upi), "UPI under Payments").toBe(true);
    expect(await before(s.main.locator("textarea").first(), s.payments), "bio under Public profile").toBe(true);
    await page.screenshot({ path: `test-results/s1-venue-account-settings-${vp}.png`, fullPage: true });
  });

  test("[S1-1] Account Settings with Razorpay off: Payments still heads the UPI setting", async ({ page }) => {
    await page.route("**/api/razorpay/oauth/status**", (route) => route.fulfill({ json: { enabled: false } }));
    await gotoDashboard(page, "/dashboard/venue/edit");
    const s = sections(page);
    await expect(s.title).toHaveText("Account settings");
    await expect(page.getByTestId("rzp-connect-card")).toHaveCount(0);
    expect(await before(s.payments, s.main.locator("[data-afa-upi-setting]"))).toBe(true);
  });

  test("[S1-4][S1-5] Bookings: no platform-fee wording, section 'Venue bookings · payments'", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await page.route("**/api/venue-bookings/direct-pay", (route) =>
      route.fulfill({ json: { asOrganiser: [], asOwner: [directPayItem()] } })
    );
    await gotoDashboard(page, "/dashboard/venue/bookings");
    const main = page.getByRole("main");
    await expect(main.getByText("Revenue is gross rental income. Multi-day bookings are marked on their start date only.")).toBeVisible();
    await expect(main).not.toContainText("platform's flat booking fee");
    const list = main.locator("[data-afa-direct-pay-list]");
    await expect(list.getByRole("heading", { level: 2 }).first()).toHaveText("Venue bookings · payments");
    await expect(main).not.toContainText("Venue bookings · direct payment");
    await page.screenshot({ path: `test-results/s1-venue-bookings-${vp}.png`, fullPage: true });
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("[S1-1] Edit Profile: UPI under Payments, the public line under Public profile", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await gotoDashboard(page, "/dashboard/organiser/edit");
    const s = sections(page);
    await expect(s.payments).toHaveText("Payments");
    await expect(s.publicProfile).toHaveText("Public profile");
    const note = s.main.locator("[data-afa-public-profile-note]");
    await expect(note).toContainText("This is what audience members and artists see");
    expect(await before(s.title, s.payments)).toBe(true);
    expect(await before(s.payments, s.publicProfile)).toBe(true);
    expect(await before(s.publicProfile, note), "the public line sits under Public profile").toBe(true);
    await page.screenshot({ path: `test-results/s1-organiser-edit-profile-${vp}.png`, fullPage: true });
  });

  test("[S1-5] Venue Requests: section 'Venue bookings · payments'", async ({ page }) => {
    await page.route("**/api/venue-booking-requests", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/venue-bookings/direct-pay", (route) =>
      route.fulfill({ json: { asOrganiser: [directPayItem()], asOwner: [] } })
    );
    await gotoDashboard(page, "/dashboard/venue-requests");
    const list = page.getByRole("main").locator("[data-afa-direct-pay-list]");
    await expect(list.getByRole("heading", { level: 2 }).first()).toHaveText("Venue bookings · payments");
  });
});

test.describe("artist", () => {
  test.use({ storageState: authFile("hrithik") });

  test("[S1-1] Edit Profile: UPI under Payments, the public line under Public profile", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await gotoDashboard(page, "/dashboard/artist/edit");
    const s = sections(page);
    await expect(s.payments).toHaveText("Payments");
    await expect(s.publicProfile).toHaveText("Public profile");
    const note = s.main.locator("[data-afa-public-profile-note]");
    await expect(note).toContainText("This is what organisers see");
    expect(await before(s.payments, s.publicProfile)).toBe(true);
    expect(await before(s.publicProfile, note)).toBe(true);
    await page.screenshot({ path: `test-results/s1-artist-edit-profile-${vp}.png`, fullPage: true });
  });
});

test.describe("audience", () => {
  test.use({ storageState: authFile("atul") });

  test("[S1-1] /profile has no public-profile heading over private settings", async ({ page }) => {
    await page.goto("/profile/");
    const main = page.getByRole("main");
    // Loaded: the profile name is in (its h1 is the phone header, hidden at 1440).
    await expect(main.locator("h1").first()).toHaveText(/\S/);
    await expect(main).not.toContainText("This is what people see");
    await expect(main.locator("[data-afa-settings-section]")).toHaveCount(0);
    await expect(page.getByTestId("rzp-connect-card")).toHaveCount(0);
  });
});
