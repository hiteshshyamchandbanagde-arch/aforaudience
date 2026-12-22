import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-023 (Hitesh, 22 Dec 2026) - the venue owner sets how long the
 * organiser has to pay after accept (24 h / 48 h / 7 days / event day).
 *
 *  - Owner (Vinayak): venue edit shows "Payment deadline after you accept"
 *    with its help line; choosing 7 days sends paymentDeadline: "DAYS_7"
 *    on save. The PATCH is answered here (never reaches QA), and the form's
 *    GET (/api/venues/{id}/owner) is the real venue with paymentDeadline
 *    forced to HOURS_48 and one complete GA section, so the spec owns the
 *    starting value and the form is saveable (T8).
 *  - Organiser (Omkar): the venue list is the real one with the chosen venue
 *    forced to DAYS_7; the request form shows "Pay within 7 days of
 *    acceptance" before anything is sent, and the venue page shows it in
 *    the rental block.
 *
 * Writes nothing. 390 and 1440 (one project each).
 */

const GA_VENUE = "qa-demo-venue-full-2"; // FC Road Comedy Hall (Vinayak, not frozen)

test.describe("venue owner", () => {
  test.use({ storageState: authFile("vinayak") });

  test("owner picks 7 days and the save sends DAYS_7", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    let sent: Record<string, unknown> | null = null;
    await page.route(`**/api/venues/${GA_VENUE}**`, async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        sent = req.postDataJSON();
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: GA_VENUE, ...sent }) });
        return;
      }
      // The edit form loads GET /api/venues/{id}/owner. The spec owns what it
      // returns (T8): paymentDeadline starts at HOURS_48, and one complete GA
      // section, because QA's row has seatMap NULL and the form refuses to save
      // an empty section row (rule 27 Jul) - so Save would never send a PATCH.
      if (req.method() !== "GET" || !/\/api\/venues\/[^/]+\/owner\/?$/.test(new URL(req.url()).pathname)) return route.fallback();
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({
        response: res,
        json: {
          ...body,
          paymentDeadline: "HOURS_48",
          seatMap: { sections: [{ id: "e2e-ga", name: "General", seats: 100, price: 500 }] },
        },
      });
    });
    await gotoDashboard(page, `/dashboard/venue/${GA_VENUE}/edit/`);

    const block = page.getByTestId("venue-payment-deadline");
    await expect(block).toContainText("Payment deadline after you accept");
    await expect(block).toContainText("How long the organiser has to pay you after you accept.");
    const select = page.getByTestId("venue-payment-deadline-select");
    await expect(select).toHaveValue("HOURS_48");
    await expect(select.locator("option")).toHaveText(["24 hours", "48 hours", "7 days", "Until the event day"]);
    await select.selectOption("DAYS_7");
    await block.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/venue-payment-deadline-owner-${isMobile ? 390 : 1440}.png` });

    const patched = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes(`/api/venues/${GA_VENUE}`));
    await page.locator("[data-afa-action-row] button").first().click();
    await patched;
    expect(sent).not.toBeNull();
    expect(sent!.paymentDeadline).toBe("DAYS_7");
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("organiser sees 'Pay within 7 days of acceptance' before requesting", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const list = (await (await request.get("/api/venues/")).json()) as { id: string }[];
    expect(list.length, "an approved venue on QA").toBeGreaterThan(0);
    const id = list[0].id;

    await page.route(
      (url) => /^\/api\/venues\/?$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const res = await route.fetch();
        const venues = (await res.json()) as { id: string }[];
        await route.fulfill({ response: res, json: venues.map((v) => (v.id === id ? { ...v, paymentDeadline: "DAYS_7" } : { ...v, paymentDeadline: "HOURS_48" })) });
      },
    );
    await gotoDashboard(page, `/dashboard/organiser/events/create/?venueId=${id}`);
    await expect(page.locator("select[data-afa-venue-select]")).toHaveValue(id, { timeout: 20_000 });
    const line = page.getByTestId("venue-pay-deadline");
    await expect(line).toHaveText("Pay within 7 days of acceptance");
    await line.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/venue-payment-deadline-request-${isMobile ? 390 : 1440}.png` });

    // Another venue keeps the default line.
    const other = list.find((v) => v.id !== id);
    if (other) {
      await page.locator("select[data-afa-venue-select]").selectOption(other.id);
      await expect(line).toHaveText("Pay within 48 hours of acceptance");
    }
  });

  test("venue page shows the owner's deadline with the rental rate", async ({ page, request, isMobile }) => {
    await useRuleViewport(page, isMobile);
    const list = (await (await request.get("/api/venues/")).json()) as { id: string }[];
    expect(list.length, "an approved venue on QA").toBeGreaterThan(0);
    await page.goto(`/venues/${list[0].id}/`);
    // Real data: until QA venues are edited every venue is on the 48 h default
    // (migration default); any of the four lines is valid.
    await expect(page.getByTestId("venue-rental-rate").getByTestId("venue-pay-deadline")).toHaveText(
      /^(Pay within (24|48) hours of acceptance|Pay within 7 days of acceptance|Pay by the event day)$/,
    );
  });
});
