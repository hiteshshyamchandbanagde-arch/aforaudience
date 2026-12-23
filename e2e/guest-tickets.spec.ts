import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B3 (23 Dec 2026) - one person, one seat + guest tickets, My Tickets side.
 * All data is answered by page.route (T8): no QA rows are read or written,
 * persona state is never touched.
 *   - "You're going as a guest" shows the guest's own ticket: QR, guest ref
 *     (AFG-...), "Guest of <host>", Download PDF -> /api/companions/<id>/ticket;
 *   - accepting a tag before the show asks "Are you going to <event> with <host>?";
 *   - the server refusing the accept (HAS_SEAT) keeps the card with Decline only
 *     and says "You already have a ticket for this show.";
 *   - a cancelled booking no longer says "Going with ... (confirmed)".
 * Server rules (seat cap, door, cancel) are covered by scripts/guest-seat.test.ts
 * and scripts/guest-tickets-wiring.test.ts.
 */

const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
const host = { id: "u-host", name: "Host Person", displayName: "Hosty" };
const ev = (id: string) => ({ id, title: `B3 Show ${id}`, date: future, startTime: "19:00", venue: { name: "E2E Venue", city: "Pune" } });

const accepted = [{ id: "tag-acc", status: "ACCEPTED", guestCode: "AFG-2345-6789", taggedBy: host, booking: { id: "bk-1", event: ev("acc") } }];
const pending = [{ id: "tag-pen", status: "PENDING", taggedBy: host, booking: { id: "bk-2", event: ev("pen") } }];

const cancelledBooking = {
  id: "bk-cancel",
  seats: { General: 2 },
  seatLabels: [],
  tierNames: ["General"],
  totalAmount: 0,
  bookingFeeAmount: 0,
  status: "CANCELLED",
  expiresAt: null,
  createdAt: past,
  cancelledAt: past,
  refundAmount: 0,
  checkedInAt: null,
  paymentMethod: "NONE",
  attendance: "RESERVED",
  upiPaidMarkedAt: null,
  ticketCode: null,
  companionTags: [{ id: "ct-1", status: "ACCEPTED", taggedUser: { id: "u-g", name: "Guesty", displayName: null, avatar: null } }],
  refundInfo: null,
  event: { id: "evt-c", title: "B3 cancelled show", date: future, startTime: "19:00", endTime: "21:00", type: "OPEN_MIC", posterImage: null, organiser: { orgName: "E2E Org" }, venue: { name: "E2E Venue", city: "Pune" } },
};

test.describe("B3 guest tickets on My Tickets", () => {
  test.use({ storageState: authFile("atul") });

  test("[B3] guest ticket card, accept copy, has-seat decline, cancelled card", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    await page.route("**/api/bookings/my**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([cancelledBooking]) })
    );
    await page.route("**/api/companions/mine**", (route) => {
      const url = route.request().url();
      const tags = url.includes("status=ACCEPTED") ? accepted : pending;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tags }) });
    });
    await page.route("**/api/companions/tag-pen/respond**", (route) =>
      route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "You already have a ticket for this show.", code: "HAS_SEAT" }) })
    );
    await gotoDashboard(page, "/tickets");

    // C2 - guest ticket
    const card = page.locator('[data-afa-guest-ticket="tag-acc"]');
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card.locator("[data-afa-guest-code]")).toHaveText("AFG-2345-6789");
    await expect(card.locator("img")).toBeVisible();
    await expect(card.locator("[data-afa-guest-pdf]")).toHaveAttribute("href", "/api/companions/tag-acc/ticket");
    await expect(page.getByText("Guest of Hosty")).toBeVisible();

    // B2 - cancelled booking: no "Going with" line
    await expect(page.getByText("B3 cancelled show").first()).toBeVisible();
    await expect(page.getByText(/Going with/)).toHaveCount(0);
    await page.screenshot({ path: `test-results/b3-guest-ticket-${vp}.png`, fullPage: true });

    // B3 - accept popup copy for a future show, then A2 refusal
    await page.getByRole("button", { name: "Confirm", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Are you going to B3 Show pen with Hosty?");
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(page.locator("[data-afa-tag-has-seat]")).toHaveText("You already have a ticket for this show.");
    await expect(page.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);
    await page.screenshot({ path: `test-results/b3-has-seat-${vp}.png`, fullPage: true });
  });
});
