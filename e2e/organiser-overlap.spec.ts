import { test, expect, hideFloatingOverlays, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";

/**
 * Batch 4 part B items 4 and 5 (25 Dec 2026), on Omkar's event page at 390
 * and 1440:
 *   - B's view: an applicant booked elsewhere at the same time has an amber
 *     row (with text, never colour alone) holding the shared timeline,
 *     "Show 1: 6:00 pm to 8:00 pm, Kothrud. Leaves at 7:45 pm. Arrives at
 *     8:15 pm. Show 2 (your show): ...", then "Waiting for the other
 *     organiser."; Approve is disabled with that reason.
 *   - A's view: an artist booked here asks to play another show: name,
 *     timeline, "Answer by {time}", Approve and Decline; Approve sends
 *     PATCH /api/artist-overlap/{id} { decision: "APPROVE" }.
 * T8: /api/events/{id}/overlaps and the PATCH are mocked; the applicant row
 * is added to the owner API's answer in the browser (route.fetch + edit),
 * so nothing is written to QA.
 */

test.use({ storageState: authFile("omkar") });

const EVENT_ID = "qa-demo-event-full-9";
const T = (hhmm: string) => new Date(`2027-01-30T${hhmm}:00+05:30`).toISOString();
const timeline = (mineN: 1 | 2, mineTitle: string) => ({
  shows: [
    { n: 1, start: T("18:00"), end: T("20:00"), area: "Kothrud", title: mineN === 1 ? mineTitle : null, mine: mineN === 1 },
    { n: 2, start: T("19:00"), end: T("21:00"), area: "Baner", title: mineN === 2 ? mineTitle : null, mine: mineN === 2 },
  ],
  leaveAt: T("19:45"),
  arriveAt: T("20:15"),
});

test("[B4-B items 4-5] overlap: amber applicant row with the timeline and disabled Approve; answer panel with Approve / Decline", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.route(`**/api/events/${EVENT_ID}/owner`, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.applications = [
      { id: "e2e-ov-app", message: "", status: "PENDING", createdAt: new Date().toISOString(), artist: { id: "e2e-ov-artist", stageName: "E2E Overlap Artist", genre: [], user: { name: "E2E Overlap Artist", displayName: null, avatar: null } }, artistRating: null },
      ...(json.applications ?? []),
    ];
    await route.fulfill({ response: res, json });
  });
  await page.route(`**/api/events/${EVENT_ID}/overlaps`, (route) =>
    route.fulfill({
      json: {
        asNew: [{ requestId: null, artistId: "e2e-ov-artist", artistName: "E2E Overlap Artist", status: "PENDING", expiresAt: T("18:00"), sameOrganiser: false, timeline: timeline(2, "Improv Theatre Jam") }],
        asBooked: [{ requestId: "e2e-ov-req", artistId: "e2e-ov-other", artistName: "E2E Asking Artist", status: "PENDING", expiresAt: T("18:00"), sameOrganiser: false, timeline: timeline(1, "Improv Theatre Jam") }],
      },
    })
  );
  const answers: unknown[] = [];
  await page.route("**/api/artist-overlap/e2e-ov-req", async (route) => {
    answers.push(route.request().postDataJSON());
    await route.fulfill({ json: { status: "APPROVED" } });
  });

  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);

  // B: the amber applicant row.
  const row = page.locator('[data-afa-application="e2e-ov-app"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("data-afa-overlap-row", "blocked");
  const items = row.locator("[data-afa-overlap-timeline] li");
  await expect(items).toHaveText([
    "Show 1: 6:00 pm to 8:00 pm, Kothrud.",
    "Leaves at 7:45 pm.",
    "Arrives at 8:15 pm.",
    "Show 2 (Improv Theatre Jam, your show): 7:00 pm to 9:00 pm, Baner.",
  ]);
  await expect(row.locator("[data-afa-overlap-reason]")).toHaveText("Waiting for the other organiser.");
  await expect(row.locator('[data-afa-review="approve"]')).toBeDisabled();
  const bg = await row.evaluate((el) => {
    const probe = document.createElement("div");
    probe.style.background = "var(--afa-amber-wash)";
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return [getComputedStyle(el).backgroundColor, want];
  });
  expect(bg[0], "the row uses the amber token").toBe(bg[1]);

  // A: the answer panel.
  const ask = page.locator('[data-afa-overlap-request="PENDING"]');
  await expect(ask).toBeVisible();
  await expect(ask).toContainText("E2E Asking Artist has another show at that time");
  await expect(ask.locator("[data-afa-overlap-timeline] li").first()).toHaveText("Show 1 (Improv Theatre Jam, your show): 6:00 pm to 8:00 pm, Kothrud.");
  await expect(ask.locator("[data-afa-overlap-timeline] li").last()).toHaveText("Show 2: 7:00 pm to 9:00 pm, Baner.");
  await expect(ask.locator("[data-afa-overlap-answer-by]")).toContainText("Answer by 6:00 pm");
  await expect(ask.locator("[data-afa-overlap-decline]")).toBeVisible();

  await hideFloatingOverlays(page);
  await ask.screenshot({ path: test.info().outputPath(`organiser-overlap-ask-${isMobile ? 390 : 1440}.png`), animations: "disabled" }); // no baseline yet: becomes expectIsolatedShot once its picture is committed
  await row.screenshot({ path: test.info().outputPath(`organiser-overlap-row-${isMobile ? 390 : 1440}.png`), animations: "disabled" }); // no baseline yet: becomes expectIsolatedShot once its picture is committed

  await ask.locator("[data-afa-overlap-approve]").click();
  await expect.poll(() => answers.length).toBe(1);
  expect(answers[0]).toEqual({ decision: "APPROVE" });
});

test("[B4-B item 4] lineup: after a yes both times stay on that artist's row", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  // A lineup row added in the browser (route.fetch + edit): nothing written.
  await page.route(`**/api/events/${EVENT_ID}/lineup`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const json = await res.json();
    json.lineup = [
      { id: "e2e-ov-perf", slot: 1, duration: 10, artistId: "e2e-ov-artist", artistName: "E2E Overlap Artist", compensationType: "FREE", feeAmount: null, buyInAmount: null, startLabel: null, endLabel: null, isFeaturedVouch: false },
      ...(json.lineup ?? []),
    ];
    await route.fulfill({ response: res, json });
  });
  await page.route(`**/api/events/${EVENT_ID}/overlaps`, (route) =>
    route.fulfill({ json: { asNew: [{ requestId: null, artistId: "e2e-ov-artist", artistName: "E2E Overlap Artist", status: "APPROVED", expiresAt: T("18:00"), sameOrganiser: false, timeline: timeline(2, "Improv Theatre Jam") }], asBooked: [] } })
  );
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}/lineup`);
  const row = page.locator('[data-afa-lineup-row="e2e-ov-perf"]');
  await expect(row).toBeVisible();
  await expect(row.locator("[data-afa-lineup-overlap] li")).toHaveText([
    "Show 1: 6:00 pm to 8:00 pm, Kothrud.",
    "Leaves at 7:45 pm.",
    "Arrives at 8:15 pm.",
    "Show 2 (Improv Theatre Jam, your show): 7:00 pm to 9:00 pm, Baner.",
  ]);
  const box = await row.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.x + box!.width, "the row stays inside the screen").toBeLessThanOrEqual(vw + 1);
});

/**
 * Batch 4 part B2 item 1 (25 Dec 2026): the applicant was booked for another
 * show after applying here and has given no times yet (NEEDS_TIMES). The
 * amber row shows only the other show's time and area, "This artist is now
 * booked for another show at that time. They must give their times first."
 * and a disabled Approve. Same mocks as above: nothing written.
 */
test("[B4-B2 item 1] booked since applying: amber row with the other show's time and area, Approve disabled", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  await page.route(`**/api/events/${EVENT_ID}/owner`, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.applications = [
      { id: "e2e-ov-app2", message: "", status: "PENDING", createdAt: new Date().toISOString(), artist: { id: "e2e-ov-artist2", stageName: "E2E Booked Since", genre: [], user: { name: "E2E Booked Since", displayName: null, avatar: null } }, artistRating: null },
      ...(json.applications ?? []),
    ];
    await route.fulfill({ response: res, json });
  });
  await page.route(`**/api/events/${EVENT_ID}/overlaps`, (route) =>
    route.fulfill({
      json: {
        asNew: [{ requestId: null, artistId: "e2e-ov-artist2", artistName: "E2E Booked Since", status: "NEEDS_TIMES", expiresAt: "", sameOrganiser: false, timeline: null, otherShow: { start: T("18:00"), end: T("20:00"), area: "Kothrud" } }],
        asBooked: [],
      },
    })
  );
  await gotoDashboard(page, `/dashboard/organiser/events/${EVENT_ID}`);
  const row = page.locator('[data-afa-application="e2e-ov-app2"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveAttribute("data-afa-overlap-row", "blocked");
  await expect(row.locator("[data-afa-overlap-other-show]")).toHaveText("Other show: 6:00 pm to 8:00 pm, Kothrud.");
  await expect(row.locator("[data-afa-overlap-timeline]")).toHaveCount(0);
  await expect(row.locator("[data-afa-overlap-reason]")).toHaveText("This artist is now booked for another show at that time. They must give their times first.");
  await expect(row.locator('[data-afa-review="approve"]')).toBeDisabled();
  await expect(row.locator('[data-afa-review="reject"]')).toBeEnabled();
  const box = await row.boundingBox();
  expect(box!.x + box!.width, "the row stays inside the screen").toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await hideFloatingOverlays(page);
  await row.screenshot({ path: test.info().outputPath(`organiser-overlap-needs-times-${isMobile ? 390 : 1440}.png`), animations: "disabled" }); // no baseline yet: becomes expectIsolatedShot once its picture is committed
});
