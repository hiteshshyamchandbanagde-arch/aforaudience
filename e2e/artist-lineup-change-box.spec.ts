import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { expectIsolatedShot } from "./helpers/isolated-shot";

/**
 * Batch 4 C2 item 1 (25 Dec 2026) - the organiser changed a booked show:
 * the artist's slot on the dashboard shows what changed, the keep note, and
 * Stay / Leave. Free slot: "Leave until {time}"; a fee the organiser already
 * paid: "Leave until {time}" plus "You pay the fee back in full within 7
 * days."; a buy-in: "Leave with full refund until {time}". Stay posts
 * keep-schedule; Leave asks once (what comes back and from whom) and posts
 * the existing cancel route. After either the box goes. Offer closed: no box.
 *
 * As Hrithik, at 390 and 1440. /api/artists/me and both POSTs are route
 * mocks: nothing is written, no refund is sent.
 */

test.use({ storageState: authFile("hrithik") });

// 14 Mar 2030, 7:30 pm IST = 14:00 UTC. Was 6:00 pm IST (12:30 UTC).
const START_DATE = "2030-03-14T00:00:00.000Z";
const UNTIL = "2030-03-13T14:00:00.000Z"; // 13 Mar 2030, 7:30 pm IST

type Money = "none" | "refund" | "fee_paid";

function offer(money: Money, amount: number, online = false) {
  return {
    open: true,
    kind: "schedule_changed",
    until: UNTIL,
    was: { startAt: "2030-03-14T12:30:00.000Z", city: "Pune", venueName: "Test Hall" },
    now: { startAt: "2030-03-14T14:00:00.000Z", city: "Pune", venueName: "Test Hall" },
    money,
    amount,
    online,
  };
}

function slot(id: string, title: string, compensationType: string, changeOffer: unknown, extra: Record<string, unknown> = {}) {
  return {
    id,
    slot: 1,
    duration: 10,
    compensationType,
    feeAmount: compensationType === "PAID" ? 1000 : null,
    buyInAmount: compensationType === "BUY_IN" ? 500 : null,
    cancelledAt: null,
    directPayStatus: compensationType === "FREE" ? null : "CONFIRMED",
    confirmedAt: "2030-01-01T10:00:00.000Z",
    onlinePaymentId: null,
    event: { id: `${id}-event`, title, date: START_DATE, startTime: "19:30", status: "PUBLISHED", venue: { name: "Test Hall", city: "Pune" }, organiser: { orgName: "C2 Test Org" } },
    reviews: [],
    changeOffer,
    ...extra,
  };
}

const FREE = slot("e2e-c2-free", "C2 Free Night", "FREE", offer("none", 0));
const FEE = slot("e2e-c2-fee", "C2 Fee Night", "PAID", offer("fee_paid", 1000));
const BUYIN = slot("e2e-c2-buyin", "C2 Buy-in Night", "BUY_IN", offer("refund", 500, true), { onlinePaymentId: "pay_e2e_c2" });
const CLOSED = slot("e2e-c2-closed", "C2 Closed Night", "FREE", { open: false });

function profile(performances: unknown[]) {
  return {
    id: "e2e-c2-artist",
    bio: "Test bio",
    genre: ["Comedy"],
    styleTag: ["Clean"],
    socialLinks: { instagram: "https://instagram.com/e2e" },
    name: "Hrithik",
    displayName: null,
    email: "hrithik.artist@aforaudience.qa",
    applications: [],
    performances,
    followers: [],
    tourStops: [],
    journeyChaptersEnabled: false,
  };
}

async function mockArtist(page: Page) {
  const calls: { id: string; path: string }[] = [];
  let rows = [FREE, FEE, BUYIN, CLOSED];
  await page.route(/\/api\/artists\/me\/?$/, (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: profile(rows) });
  });
  await page.route(/\/api\/invites\/mine/, (route) => route.fulfill({ json: [] }));
  await page.route(/\/api\/performances\/(e2e-c2-[^/]+)\/(keep-schedule|cancel)\/?$/, (route) => {
    const m = route.request().url().match(/\/api\/performances\/(e2e-c2-[^/]+)\/(keep-schedule|cancel)/)!;
    calls.push({ id: m[1], path: m[2] });
    // The server's answer after it: Stay closes the offer, Leave cancels the slot.
    rows = rows.map((r) => (r.id !== m[1] ? r : m[2] === "keep-schedule" ? { ...r, changeOffer: { open: false } } : { ...r, cancelledAt: new Date().toISOString() }));
    return route.fulfill({ json: { ok: true } });
  });
  return calls;
}

function box(page: Page, id: string) {
  return page.locator(`[data-afa-lineup-change="${id}"]`);
}

async function open(page: Page, isMobile: boolean) {
  await useRuleViewport(page, isMobile);
  const calls = await mockArtist(page);
  await page.goto("/dashboard/artist/");
  await hideFloatingOverlays(page);
  await expect(box(page, FREE.id)).toBeVisible({ timeout: 30_000 });
  return calls;
}

test("[C2 item 1] free, fee and buy-in: what changed, keep note, the right Leave label; 44 px buttons; no sideways scroll", async ({ page, isMobile }) => {
  const vp = isMobile ? 390 : 1440;
  await open(page, isMobile);

  const free = box(page, FREE.id);
  await expect(free).toContainText("The organiser changed this show");
  await expect(free.locator("[data-afa-lineup-change-was]")).toContainText(/6:00\s?pm/i);
  await expect(free.locator("[data-afa-lineup-change-now]")).toContainText(/7:30\s?pm/i);
  await expect(free.locator("[data-afa-lineup-change-keep-note]")).toHaveText("If you do nothing, you keep your slot.");
  await expect(free.locator("[data-afa-lineup-leave]")).toHaveText(/^Leave until 13 Mar 2030, 7:30\s?pm$/i);
  await expect(free).not.toContainText(/refund/i);

  const fee = box(page, FEE.id);
  await expect(fee.locator("[data-afa-lineup-leave]")).toHaveText(/^Leave until 13 Mar 2030, 7:30\s?pm$/i);
  await expect(fee.locator("[data-afa-lineup-change-fee-note]")).toHaveText("You pay the fee back in full within 7 days.");

  const buyin = box(page, BUYIN.id);
  await expect(buyin.locator("[data-afa-lineup-leave]")).toHaveText(/^Leave with full refund until 13 Mar 2030, 7:30\s?pm$/i);

  for (const b of [free, fee, buyin]) {
    for (const btn of [b.locator("[data-afa-lineup-stay]"), b.locator("[data-afa-lineup-leave]")]) {
      const h = (await btn.boundingBox())!.height;
      expect(h, "44 px tap target").toBeGreaterThanOrEqual(44);
    }
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "no sideways scroll").toBeLessThanOrEqual(0);

  // Offer closed: no box on that slot.
  await expect(box(page, CLOSED.id)).toHaveCount(0);
  await expectIsolatedShot(buyin, `artist-lineup-change-buyin-${vp}.png`);
});

test("[C2 item 1] Stay: keep-schedule is posted, the box goes, the slot stays", async ({ page, isMobile }) => {
  const calls = await open(page, isMobile);
  await box(page, FREE.id).locator("[data-afa-lineup-stay]").click();
  await expect(box(page, FREE.id)).toHaveCount(0);
  expect(calls).toEqual([{ id: FREE.id, path: "keep-schedule" }]);
  await expect(page.getByText("C2 Free Night")).toBeVisible();
});

test("[C2 item 1] Leave (buy-in): one confirm says what comes back and from whom, then the cancel route; the slot goes", async ({ page, isMobile }) => {
  const calls = await open(page, isMobile);
  await box(page, BUYIN.id).locator("[data-afa-lineup-leave]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Leave this show?");
  await expect(dialog).toContainText("Your ₹500 buy-in comes back to you in full, refunded online by C2 Test Org.");
  expect(calls, "nothing sent before the confirm").toEqual([]);
  await dialog.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(box(page, BUYIN.id)).toHaveCount(0);
  expect(calls).toEqual([{ id: BUYIN.id, path: "cancel" }]);
  await expect(page.getByText("C2 Buy-in Night")).toHaveCount(0);
});

test("[C2 item 1] Leave (fee paid, free): the confirm names who pays back, or says no money moves", async ({ page, isMobile }) => {
  const calls = await open(page, isMobile);
  await box(page, FEE.id).locator("[data-afa-lineup-leave]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("You pay the ₹1,000 fee back to C2 Test Org in full within 7 days.");
  // Keep the slot from the dialog: nothing is sent.
  await dialog.getByRole("button", { name: "Stay" }).click();
  await expect(dialog).toHaveCount(0);
  await box(page, FREE.id).locator("[data-afa-lineup-leave]").click();
  await expect(page.getByRole("dialog")).toContainText("Nothing was paid, so no money changes hands.");
  await page.getByRole("dialog").getByRole("button", { name: "Stay" }).click();
  expect(calls).toEqual([]);
});
