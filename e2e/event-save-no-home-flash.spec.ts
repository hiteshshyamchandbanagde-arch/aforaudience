import type { Page } from "@playwright/test";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-039 - after saving an event edit, "Finding shows near you" (the
 * home page's loader line) flashed before the event page. Root cause: no
 * redirect via "/" - the event page's own loader passes "Loading..." and
 * the v2 loader swapped any "Loading..." for the home line
 * (src/lib/loader-text.ts now keeps a page's own label).
 *
 * Owns its data (T8): the event read and PATCH are stubbed with page.route,
 * nothing is written to QA. The event read after the save is held back
 * 1.5 s so the event page's loader is surely on screen while we watch.
 *
 * Regression shape: on origin/qa the loader reads "Finding shows near you"
 * during that 1.5 s, so the "never saw the home line" check fails.
 * Runs at 390 and 1440 (phone / desktop projects).
 */

const HOME_LOADER_TEXT = "Finding shows near you";
const SAVE_DRAFT = "Save as Draft";
const MOCK_EVENT_ID = "e2emock2612evt0039";

function inAWeek(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const MOCK_EVENT = {
  id: MOCK_EVENT_ID,
  title: "E2E mock: no home flash",
  description: "Stubbed event for BUG-2612-039.",
  type: "COMEDY",
  status: "DRAFT",
  date: `${inAWeek()}T00:00:00.000Z`,
  startTime: "19:00",
  endTime: "21:00",
  isFree: true,
  paymentMode: "FREE",
  ticketPrice: null,
  totalSeats: 50,
  surpriseAct: false,
  plusOnesRequired: 0,
  termsChecklist: [],
  defaultCompensationType: "FREE",
  defaultFeeAmount: null,
  defaultBuyInAmount: null,
  venue: null,
  venueBooking: null,
  ticketTiers: [],
  celebrities: [],
  panelists: [],
  lineup: [],
  applications: [],
  performances: [],
};

async function stub(page: Page) {
  const state = { patched: false };
  await page.route("**/api/platform-settings/launch-waves**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ W1: true, W2: true, W3: true, W4: true }) })
  );
  await page.route(/\/api\/venues\/?(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/owner`), async (route) => {
    // After the save, hold the event page's read so its loader is on screen.
    if (state.patched) await new Promise((r) => setTimeout(r, 1500));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_EVENT) });
  });
  await page.route(new RegExp(`/api/events/${MOCK_EVENT_ID}/?(\\?.*)?$`), (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    state.patched = true;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_EVENT) });
  });
}

test.describe("BUG-2612-039 event edit save goes straight to the event page (Omkar, stubbed)", () => {
  test.use({ storageState: authFile("omkar") });

  test("[BUG-2612-039] Edit save: URL never '/', the home loader line never shows @390/@1440", async ({ page, isMobile }) => {
    await useRuleViewport(page, isMobile);
    await stub(page);
    // Records, from the first paint of every document, whether the home line ever appears.
    await page.addInitScript((needle: string) => {
      const w = window as unknown as { __afaSawHomeLoader?: boolean };
      w.__afaSawHomeLoader = false;
      const check = () => {
        if (document.body && document.body.innerText.includes(needle)) w.__afaSawHomeLoader = true;
      };
      new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
    }, HOME_LOADER_TEXT);

    await page.goto(`/dashboard/organiser/events/${MOCK_EVENT_ID}/edit/`);
    await hideFloatingOverlays(page);
    await expect(page.locator('input[name="totalSeats"]')).toHaveValue("50");

    const paths: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname);
    });
    await page.evaluate(() => {
      (window as unknown as { __afaSawHomeLoader?: boolean }).__afaSawHomeLoader = false;
    });

    await page.getByRole("button", { name: SAVE_DRAFT }).click();
    await page.waitForURL(new RegExp(`/dashboard/organiser/events/${MOCK_EVENT_ID}/?$`));
    // The held read: the event page's own loader shows, and not the home line.
    await expect(page.getByText(HOME_LOADER_TEXT)).toHaveCount(0);
    await expect(page.getByText("E2E mock: no home flash").first()).toBeVisible({ timeout: 15_000 });

    expect(paths, "never navigates through the home page").not.toContain("/");
    expect(await page.evaluate(() => (window as unknown as { __afaSawHomeLoader?: boolean }).__afaSawHomeLoader)).toBe(false);
  });
});
