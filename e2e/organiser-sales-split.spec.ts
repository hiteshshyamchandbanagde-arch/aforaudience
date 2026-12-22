import type { Page, Route } from "@playwright/test";
import { test, expect, gotoDashboard, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * GEN-2612-006 - organiser Sales: "Gross Revenue" is now Collected + Due at
 * entry (AFA never collects pay-at-entry money), with Expected total as the
 * sub-line and a muted no-show line. The revenue chart's x-axis is
 * horizontal short dates ("15 Dec") with at most 6 labels, never overlapping.
 * The maths is covered by scripts/sales-split.test.ts and
 * scripts/sales-axis.test.ts; this checks what the pages render.
 *
 * As Omkar. The browser's copy of the sales APIs keeps QA's real response
 * but gets known totals and a 14-day timeline, so the figures are fixed
 * whatever QA's bookings are. Read-only. Runs at 390 and 1440.
 */

test.use({ storageState: authFile("omkar") });

// GEN-2612-006c - English whatever Omkar's account language is. The
// LocaleProvider (src/lib/i18n/translate.tsx) takes the device's
// localStorage "afa-locale", then lets the account's preferredLocale from
// GET /api/users/me win. dashboard-i18n-organiser.spec.ts sets that account
// value on another worker, so this page's copy of /api/users/me reports
// none and the device says en. Browser-only: QA's account row is untouched.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("afa-locale", "en");
    } catch {}
  });
  await page.route(/\/api\/users\/me\/?(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = (await res.json().catch(() => null)) as { user?: Record<string, unknown> } | null;
    if (!body?.user) return route.fulfill({ response: res });
    body.user = { ...body.user, preferredLocale: null };
    await route.fulfill({ response: res, json: body });
  });
});

const SPLIT = { collected: 1520, dueAtEntry: 300, noShow: 100, expectedTotal: 1820, hasAtEntry: true };
const ONLINE_ONLY = { collected: 1520, dueAtEntry: 0, noShow: 0, expectedTotal: 1520, hasAtEntry: false };

function timeline(withSeats: boolean) {
  const today = Date.now();
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today - (13 - i) * 86_400_000);
    return { date: d.toISOString().slice(0, 10), revenue: 100 * (i + 1), ...(withSeats ? { seats: i + 1 } : {}) };
  });
}

async function patch(route: Route, totals: Record<string, unknown>, withSeats: boolean) {
  const res = await route.fetch();
  const body = (await res.json()) as { totals: Record<string, unknown>; timeline: unknown[] };
  body.totals = { ...body.totals, grossRevenue: 1920, ...totals };
  body.timeline = timeline(withSeats);
  await route.fulfill({ response: res, json: body });
}

async function mockSales(page: Page, totals: Record<string, unknown>) {
  await page.route("**/api/organisers/sales-overview**", (r) => patch(r, totals, false));
  await page.route(/\/api\/events\/[^/]+\/sales/, (r) => patch(r, totals, true));
}

async function anEventId(page: Page): Promise<string> {
  const res = await page.request.get("/api/events/my-events/");
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as unknown;
  const list = (Array.isArray(body) ? body : ((body as { events?: unknown[] }).events ?? [])) as { id: string }[];
  expect(list.length, "Omkar has events in QA").toBeGreaterThan(0);
  return list[0].id;
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page scrolls sideways").toBeLessThanOrEqual(0);
}

/** Axis labels are horizontal, short ("15 Dec"), at most 6 shown, none overlapping. */
async function expectReadableAxis(page: Page) {
  const labels = page.getByTestId("sales-axis-label");
  await expect(labels).toHaveCount(14);
  const info = await labels.evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { text: (el.textContent || "").trim(), writing: cs.writingMode, transform: cs.transform, visible: cs.visibility === "visible", left: r.left, right: r.right, width: r.width, height: r.height };
    }),
  );
  for (const l of info) {
    expect(l.writing, `"${l.text}" is rotated`).toBe("horizontal-tb");
    expect(l.transform).toBe("none");
    expect(l.text).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
    expect(l.width).toBeGreaterThan(l.height);
  }
  const shown = info.filter((l) => l.visible);
  expect(shown.length).toBeGreaterThanOrEqual(1);
  expect(shown.length).toBeLessThanOrEqual(6);
  for (let i = 1; i < shown.length; i++) {
    expect(shown[i].left, `"${shown[i - 1].text}" overlaps "${shown[i].text}"`).toBeGreaterThanOrEqual(shown[i - 1].right);
  }
}

test("[GEN-2612-006] Sales overview: Collected + Due at entry replace Gross Revenue; axis dates are horizontal", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockSales(page, SPLIT);
  await gotoDashboard(page, "/dashboard/organiser/sales/");
  await hideFloatingOverlays(page);
  const main = page.getByRole("main");
  await expect(main.getByText("Gross Revenue", { exact: true })).toHaveCount(0);
  const collected = page.getByTestId("sales-collected");
  await expect(collected).toContainText("Collected");
  await expect(collected).toContainText("₹1,520");
  await expect(collected).toContainText("Expected total ₹1,820");
  await expect(collected.getByTestId("sales-no-show")).toHaveText("₹100 not collected (no-shows)");
  const due = page.getByTestId("sales-due-at-entry");
  await expect(due).toContainText("Due at entry");
  await expect(due).toContainText("₹300");
  await expectReadableAxis(page);
  await expectNoHorizontalScroll(page);
});

test("[GEN-2612-006] Sales overview: no pay-at-entry bookings → only Collected, no ₹0 Due tile or no-show line", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await mockSales(page, ONLINE_ONLY);
  await gotoDashboard(page, "/dashboard/organiser/sales/");
  await expect(page.getByTestId("sales-collected")).toContainText("₹1,520");
  await expect(page.getByTestId("sales-due-at-entry")).toHaveCount(0);
  await expect(page.getByTestId("sales-no-show")).toHaveCount(0);
  await expect(page.getByTestId("sales-collected")).not.toContainText("Expected total");
});

test("[GEN-2612-006] Event sales: Collected + Due at entry, readable axis, fits at 390", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const eventId = await anEventId(page);
  await mockSales(page, SPLIT);
  await gotoDashboard(page, `/dashboard/organiser/events/${eventId}/sales/`);
  await hideFloatingOverlays(page);
  await expect(page.getByRole("main").getByText("Gross Revenue", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("sales-collected")).toContainText("₹1,520");
  await expect(page.getByTestId("sales-collected")).toContainText("Expected total ₹1,820");
  await expect(page.getByTestId("sales-no-show")).toHaveText("₹100 not collected (no-shows)");
  await expect(page.getByTestId("sales-due-at-entry")).toContainText("₹300");
  await expectReadableAxis(page);
  await expectNoHorizontalScroll(page);
});

test("[GEN-2612-006] Event sales: online-only event shows only Collected", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const eventId = await anEventId(page);
  await mockSales(page, ONLINE_ONLY);
  await gotoDashboard(page, `/dashboard/organiser/events/${eventId}/sales/`);
  await expect(page.getByTestId("sales-collected")).toContainText("₹1,520");
  await expect(page.getByTestId("sales-due-at-entry")).toHaveCount(0);
});

// GEN-2612-006b - By event uses the same Collected rule as the card: the
// column is "Collected" (not "Revenue"), due / no-show sit in a muted
// sub-line, and the rows add up to the Collected card.
const BY_EVENT = [
  { id: "e2e-gen2612006b-a", title: "Long titled comedy night at the Habitat with friends", status: "PUBLISHED", totalSeats: 100, revenue: 1720, collected: 520, dueAtEntry: 0, noShow: 1200, ticketsSold: 4, bookings: 2 },
  { id: "e2e-gen2612006b-b", title: "Open mic", status: "PUBLISHED", totalSeats: 50, revenue: 1300, collected: 1000, dueAtEntry: 300, noShow: 0, ticketsSold: 3, bookings: 2 },
  { id: "e2e-gen2612006b-c", title: "Poetry evening", status: "PUBLISHED", totalSeats: 40, revenue: 0, collected: 0, dueAtEntry: 0, noShow: 0, ticketsSold: 0, bookings: 0 },
];

test("[GEN-2612-006b] Sales overview: By event column is Collected, sub-line for due / no-shows, rows add up to the card", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.route("**/api/organisers/sales-overview**", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as Record<string, unknown>;
    body.totals = { ...(body.totals as object), grossRevenue: 3020, collected: 1520, dueAtEntry: 300, noShow: 1200, expectedTotal: 1820, hasAtEntry: true };
    body.events = BY_EVENT;
    body.timeline = timeline(false);
    await route.fulfill({ response: res, json: body });
  });
  await gotoDashboard(page, "/dashboard/organiser/sales/");
  await hideFloatingOverlays(page);

  const head = page.getByTestId("sales-by-event-head");
  await expect(head.getByTestId("sales-by-event-col-amount")).toHaveText("Collected");
  await expect(head).not.toContainText(/revenue/i);

  const rows = page.getByTestId("sales-by-event-row");
  await expect(rows).toHaveCount(3);
  const first = rows.nth(0).getByTestId("sales-by-event-collected");
  await expect(first).toContainText("₹520");
  await expect(first.getByTestId("sales-by-event-noshow")).toHaveText("₹1,200 not collected (no-shows)");
  await expect(first.getByTestId("sales-by-event-due")).toHaveCount(0);
  const second = rows.nth(1).getByTestId("sales-by-event-collected");
  await expect(second).toContainText("₹1,000");
  await expect(second.getByTestId("sales-by-event-due")).toHaveText("Due at entry ₹300");
  await expect(second.getByTestId("sales-by-event-noshow")).toHaveCount(0);
  const third = rows.nth(2).getByTestId("sales-by-event-collected");
  await expect(third.getByTestId("sales-by-event-due")).toHaveCount(0);
  await expect(third.getByTestId("sales-by-event-noshow")).toHaveCount(0);

  // Row Collected amounts (first line only) add up to the Collected card.
  const amounts = await rows.getByTestId("sales-by-event-collected").evaluateAll((els) =>
    els.map((el) => Number((el.firstChild?.textContent || "").replace(/[^\d]/g, ""))),
  );
  expect(amounts.reduce((a, b) => a + b, 0)).toBe(1520);
  await expect(page.getByTestId("sales-collected")).toContainText("₹1,520");

  // Sub-lines never push the page sideways, and stay inside their row.
  await expectNoHorizontalScroll(page);
  // BUG-2612-052 - under 480 px the table rows are not rendered (stacked
  // cards replace them; sales-by-event-phone.spec.ts checks those fit), so
  // the row box exists only at 1440.
  if (!isMobile) {
    const rowBox = await rows.nth(0).boundingBox();
    const subBox = await first.getByTestId("sales-by-event-noshow").boundingBox();
    expect(rowBox && subBox && subBox.x + subBox.width <= rowBox.x + rowBox.width + 1, "no-show line overflows its row").toBe(true);
  }
});

test("[GEN-2612-006b] Sales overview: real API sorts By event by Collected and rows add up to the card", async ({ page }) => {
  const res = await page.request.get("/api/organisers/sales-overview?range=all");
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { totals: { collected: number; dueAtEntry: number; noShow: number }; events: { collected: number; dueAtEntry: number; noShow: number; revenue: number }[] };
  const sum = (k: "collected" | "dueAtEntry" | "noShow") => body.events.reduce((s, e) => s + e[k], 0);
  expect(sum("collected")).toBe(body.totals.collected);
  expect(sum("dueAtEntry")).toBe(body.totals.dueAtEntry);
  expect(sum("noShow")).toBe(body.totals.noShow);
  for (let i = 1; i < body.events.length; i++) expect(body.events[i - 1].collected).toBeGreaterThanOrEqual(body.events[i].collected);
  for (const e of body.events) expect(e.collected + e.dueAtEntry + e.noShow).toBe(e.revenue);
});
