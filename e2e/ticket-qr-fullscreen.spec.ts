import type { Locator, Page } from "@playwright/test";
import QRCode from "qrcode";
import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * B7 FIX-2 (Hitesh, 23 Dec 2026) - tap the ticket QR to open it full screen.
 * On My Tickets, the buyer ticket's QR and the guest ticket's QR are real
 * buttons ("Tap to enlarge" under them). Tapping one opens a full-screen
 * view on a plain WHITE background, the QR as large as the screen allows,
 * then the event name, "Admit N" (guest: "Guest of {host}, Admit 1") and
 * the ticket / guest ref. The big QR decodes to the same value as the
 * small one (read module by module, quiet zone white). It closes with the
 * X (focus back on the QR button), Esc, a tap outside the QR, and the
 * browser back button, which closes the view and stays on My Tickets.
 * A past ticket still has no QR button.
 *
 * All data is answered by page.route (T8): no QA rows are read or written,
 * persona state is never touched. As Atul, at 390 and 1440.
 * Pure rules (caption, size, Wake Lock, offline drawing): scripts/qr-fullscreen.test.ts.
 * HUMAN: real phone - brightness, a door scanner reading the big QR, screen stays awake.
 */

const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
const host = { id: "u-host", name: "Host Person", displayName: "Hosty" };

function booking(id: string, title: string, date: string, ticketCode: string) {
  return {
    id,
    seats: { General: 3 },
    seatLabels: [],
    tierNames: ["General"],
    totalAmount: 0,
    bookingFeeAmount: 0,
    status: "CONFIRMED",
    expiresAt: null,
    createdAt: past,
    cancelledAt: null,
    refundAmount: 0,
    checkedInAt: null,
    paymentMethod: "NONE",
    attendance: "RESERVED",
    upiPaidMarkedAt: null,
    ticketCode,
    companionTags: [],
    refundInfo: null,
    event: { id: `evt-${id}`, title, date, startTime: "19:00", endTime: "21:00", type: "OPEN_MIC", posterImage: null, organiser: { orgName: "E2E Org" }, venue: { name: "E2E Venue", city: "Pune" } },
  };
}

const BUYER_ID = "bk-fs-future-0001";
const bookings = [booking(BUYER_ID, "FS Buyer Show", future, "AFA-FS01-0001"), booking("bk-fs-past-0002", "FS Past Show", past, "AFA-FS02-0002")];
const GUEST_CODE = "AFG-7788-9900";
const accepted = [
  { id: "tag-fs", status: "ACCEPTED", guestCode: GUEST_CODE, taggedBy: host, booking: { id: "bk-host", event: { id: "evt-g", title: "FS Guest Show", date: future, startTime: "20:00", venue: { name: "E2E Venue", city: "Pune" } } } },
];

/** The QR symbol for `value` as qrcode draws it, as rows of 0/1. */
function symbolFor(value: string): string[] {
  const { modules } = QRCode.create(value, {});
  const rows: string[] = [];
  for (let r = 0; r < modules.size; r++) {
    let row = "";
    for (let c = 0; c < modules.size; c++) row += modules.get(r, c) ? "1" : "0";
    rows.push(row);
  }
  return rows;
}

/** Reads the QR image module by module from its edge, with the 4-module white quiet zone. */
async function readQr(img: Locator, n: number): Promise<{ symbol: string[]; quietWhite: boolean }> {
  await expect(img).toHaveJSProperty("complete", true);
  return img.evaluate((el, [size, q]) => {
    const image = el as HTMLImageElement;
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const total = size + 2 * q;
    const step = canvas.width / total;
    const symbol: string[] = [];
    let quietWhite = true;
    for (let r = 0; r < total; r++) {
      let row = "";
      for (let c = 0; c < total; c++) {
        const [red, green, blue] = ctx.getImageData(Math.floor((c + 0.5) * step), Math.floor((r + 0.5) * step), 1, 1).data;
        const inside = r >= q && r < q + size && c >= q && c < q + size;
        if (inside) row += red + green + blue < 384 ? "1" : "0";
        else if (red < 250 || green < 250 || blue < 250) quietWhite = false;
      }
      if (row) symbol.push(row);
    }
    return { symbol, quietWhite };
  }, [n, 4] as const);
}

async function mockTickets(page: Page) {
  await page.route(/\/api\/bookings\/my\/?(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bookings) }));
  await page.route("**/api/companions/mine**", (route) => {
    const tags = route.request().url().includes("status=ACCEPTED") ? accepted : [];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tags }) });
  });
}

/** Opens the full-screen view from `open`, checks it, returns the dialog. */
async function openAndCheck(page: Page, open: Locator, value: string, lines: { title: string; admit: string; ref: string }, vp: number, name: string) {
  await open.click();
  const view = page.locator("[data-afa-qr-fullscreen]");
  await expect(view, `${name}: full-screen view open`).toBeVisible();
  await expect(view).toHaveAttribute("role", "dialog");
  // Plain white in both themes.
  expect(await view.evaluate((el) => getComputedStyle(el).backgroundColor), `${name}: white background`).toBe("rgb(255, 255, 255)");
  await expect(view.locator("[data-afa-qr-fullscreen-title]")).toHaveText(lines.title);
  await expect(view.locator("[data-afa-qr-fullscreen-admit]")).toHaveText(lines.admit);
  await expect(view.locator("[data-afa-qr-fullscreen-ref]")).toHaveText(lines.ref);
  // As large as the screen allows: most of the width on a phone, big on a laptop.
  const big = view.locator("[data-afa-qr-fullscreen-img]");
  const box = (await big.boundingBox())!;
  expect(box.width, `${name}: big QR`).toBeGreaterThanOrEqual(vp === 390 ? 340 : 450);
  // Same value as the ticket, read module by module, quiet zone white.
  const symbol = symbolFor(value);
  const read = await readQr(big, symbol.length);
  expect(read.quietWhite, `${name}: white quiet zone`).toBe(true);
  expect(read.symbol, `${name}: full-screen QR decodes to ${value}`).toEqual(symbol);
  await page.screenshot({ path: `test-results/b7-qr-fullscreen-${name}-${vp}.png` });
  return view;
}

test.describe("B7 FIX-2 ticket QR full screen", () => {
  test.use({ storageState: authFile("atul") });

  test("[B7-FIX2] buyer and guest QR open full screen, decode, close by X, back, Esc and outside tap", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await useRuleViewport(page, isMobile);
    await mockTickets(page);
    await gotoDashboard(page, "/tickets");

    const opens = page.locator("[data-afa-qr-open]");
    // Buyer (future) + guest; the past ticket has no QR, so no button.
    await expect(opens, "two QR buttons: buyer and guest, none for the past ticket").toHaveCount(2, { timeout: 20_000 });
    const buyerOpen = page.locator("[data-afa-ticket-qr] [data-afa-qr-open]");
    const guestOpen = page.locator(`[data-afa-guest-ticket="tag-fs"] [data-afa-qr-open]`);
    await expect(buyerOpen).toHaveAccessibleName("Open the ticket QR full screen");
    await expect(page.locator("[data-afa-ticket-qr] [data-afa-qr-hint]")).toHaveText("Tap to enlarge");
    await expect(page.locator(`[data-afa-guest-ticket="tag-fs"] [data-afa-qr-hint]`)).toHaveText("Tap to enlarge");
    const url = page.url();

    // Buyer: open, decode, close with the X; focus back on the QR button.
    let view = await openAndCheck(page, buyerOpen, BUYER_ID, { title: "FS Buyer Show", admit: "Admit 3", ref: "AFA-FS01-0001" }, vp, "buyer");
    await view.getByRole("button", { name: "Close" }).click();
    await expect(view).toHaveCount(0);
    await expect(buyerOpen, "focus returns to the QR button").toBeFocused();
    expect(page.url()).toBe(url);
    // Closing by X takes the view's history entry back off (no stale entry for back).
    await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown> | null)?.afaQrFullscreen ?? null)).toBeNull();

    // Buyer: back button closes the view and stays on My Tickets.
    view = await openAndCheck(page, buyerOpen, BUYER_ID, { title: "FS Buyer Show", admit: "Admit 3", ref: "AFA-FS01-0001" }, vp, "buyer");
    await page.goBack();
    await expect(view, "back closes the view").toHaveCount(0);
    expect(page.url(), "back does not leave My Tickets").toBe(url);
    await expect(opens).toHaveCount(2);

    // Guest: open, decode the guest code, close by back.
    view = await openAndCheck(page, guestOpen, GUEST_CODE, { title: "FS Guest Show", admit: "Guest of Hosty, Admit 1", ref: GUEST_CODE }, vp, "guest");
    await page.goBack();
    await expect(view).toHaveCount(0);
    expect(page.url()).toBe(url);

    // Guest: Esc closes; then a tap outside the QR closes; focus back each time.
    await guestOpen.click();
    await expect(view).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
    await expect(guestOpen).toBeFocused();
    await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown> | null)?.afaQrFullscreen ?? null)).toBeNull();
    await guestOpen.click();
    await expect(view).toBeVisible();
    await view.click({ position: { x: 5, y: 5 } });
    await expect(view, "a tap outside the QR closes").toHaveCount(0);
    expect(page.url()).toBe(url);

    // Keyboard: Enter on the buyer QR button opens the view (not the event
    // behind the role=link card); Enter on the X closes it, still on My Tickets.
    await buyerOpen.focus();
    await page.keyboard.press("Enter");
    await expect(view).toBeVisible();
    await expect(view.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(view).toHaveCount(0);
    await expect(buyerOpen).toBeFocused();
    expect(page.url(), "Enter on the QR or the X does not open the event").toBe(url);

    // Closing by X / Esc / outside tap took the history entry back off:
    // one back now leaves the view-free page as before, not a stale entry.
    await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown> | null)?.afaQrFullscreen ?? null)).toBeNull();
  });
});
