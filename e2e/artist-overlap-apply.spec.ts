import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { test, expect, hideFloatingOverlays } from "./helpers/test";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";
import { JAIPUR_EVENT_TITLE, openArtistEventsAllCities } from "./helpers/events";

/**
 * Batch 4 part B item 3 (25 Dec 2026): applying to a show that overlaps one
 * the artist is already booked for opens one step, "You already have a show
 * at this time", with that show's name and time and two time fields in the
 * order of the evening ("I leave {earlier show} at", "I arrive at {later
 * show} at"), "30 minutes to travel" and "We ask the organiser of {booked
 * show}. No answer in 24 hours means no." Times that don't fit are refused
 * in the form (no request goes out); good times are sent as overlapTimes.
 *
 * T8: POST /api/applications is mocked with page.route (first answer the
 * 409 ARTIST_OVERLAP_TIMES the server gives, then 201 PENDING), so nothing
 * is applied for. The booked show is made up by the mock; the Browse
 * Events page and its Jaipur card come from QA. The artist is the spec's
 * own throwaway account (created here, deleted after), never a persona: a
 * persona applying would push to a real phone (scripts/e2e-push-targets.test.ts).
 */

const RUN = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
const USER_ID = `e2eovart${RUN}`;
const EMAIL = `e2e.overlap.artist.${RUN}@example.com`;
const PASSWORD = randomBytes(18).toString("base64url");

test.beforeAll(async () => {
  const hash = await bcrypt.hash(PASSWORD, 12);
  await withQaDb(async (db) => {
    // onboardedAt set: no welcome sequence over the page.
    await db.query(
      `INSERT INTO "User" (id, name, "displayName", email, password, role, "isVerified", "isApproved", "onboardedAt", "updatedAt")
       VALUES ($1, $2, 'E2E Overlap Artist', $3, $4, 'ARTIST', true, true, now(), now())`,
      [USER_ID, `e2e_ov_artist_${RUN}`, EMAIL, hash]
    );
    await db.query(`INSERT INTO "Artist" (id, "userId") VALUES ($1, $2)`, [`${USER_ID}a`, USER_ID]);
  });
});

test.afterAll(async () => {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "Artist" WHERE "userId" = $1`, [USER_ID]);
    await db.query(`DELETE FROM "User" WHERE id = $1`, [USER_ID]);
  });
});

const BOOKED = { performanceId: "e2e-overlap-perf", title: "E2E Booked Show", date: "2027-01-30T00:00:00.000Z", startTime: "18:00", endTime: "20:00" };
const NEW_SHOW = { title: JAIPUR_EVENT_TITLE, date: "2027-01-30T00:00:00.000Z", startTime: "19:00", endTime: "21:00" };

test("[B4-B item 3] overlapping show: two-times step in evening order, checks, sends the times @needs-db", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  // Sign the throwaway artist in (same credentials call as global-setup).
  const { csrfToken } = (await (await page.request.get("/api/auth/csrf/")).json()) as { csrfToken: string };
  await page.request.post("/api/auth/callback/credentials/", { form: { csrfToken, identifier: EMAIL, password: PASSWORD, json: "true" } });
  expect(((await (await page.request.get("/api/auth/session/")).json()) as { user?: unknown }).user, "throwaway artist signed in").toBeTruthy();
  const posts: Array<Record<string, unknown>> = [];
  await page.route("**/api/applications", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posts.push(body);
    if (!body.overlapTimes) {
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "You already have a show at this time", code: "ARTIST_OVERLAP_TIMES", newShow: NEW_SHOW, shows: [BOOKED] }),
      });
    }
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "e2e-app", status: "PENDING" }) });
  });

  const card = page.locator("[data-afa-browse-event]", { has: page.locator("h3", { hasText: JAIPUR_EVENT_TITLE }) });
  const apply = card.locator('[data-afa-apply="apply"]');
  await openArtistEventsAllCities(page, apply);
  await apply.click();

  const step = card.locator("[data-afa-overlap-step]");
  await expect(step).toBeVisible();
  await expect(step).toContainText("You already have a show at this time");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("E2E Booked Show");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("6:00 pm");
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("8:00 pm");
  // Evening order: the booked show starts first, so you leave it and arrive at the new one.
  await expect(step.locator("label").nth(0)).toContainText("I leave E2E Booked Show at");
  await expect(step.locator("label").nth(1)).toContainText(`I arrive at ${JAIPUR_EVENT_TITLE} at`);
  await expect(step).toContainText("30 minutes to travel");
  await expect(step.locator("[data-afa-overlap-ask-note]")).toHaveText("We ask the organiser of E2E Booked Show. No answer in 24 hours means no.");
  await expect(step).not.toContainText(/first show/i);

  await hideFloatingOverlays(page);
  await step.screenshot({ path: test.info().outputPath(`artist-overlap-step-${isMobile ? 390 : 1440}.png`), animations: "disabled" }); // no baseline yet: becomes expectIsolatedShot once its picture is committed

  // Leaving after the earlier show ends: refused in the form, nothing sent.
  await step.locator("[data-afa-overlap-leave]").fill("20:30");
  await step.locator("[data-afa-overlap-arrive]").fill("20:45");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step.locator("[data-afa-overlap-error]")).toHaveText("The time you leave must be during E2E Booked Show.");
  // Arriving before leaving.
  await step.locator("[data-afa-overlap-leave]").fill("19:50");
  await step.locator("[data-afa-overlap-arrive]").fill("19:30");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step.locator("[data-afa-overlap-error]")).toHaveText("You can't arrive before you leave.");
  expect(posts.length, "no request for times that don't fit").toBe(1);

  await step.locator("[data-afa-overlap-leave]").fill("19:45");
  await step.locator("[data-afa-overlap-arrive]").fill("20:15");
  await step.locator("[data-afa-overlap-send]").click();
  await expect(step).toBeHidden();
  expect(posts.length).toBe(2);
  expect(posts[1].overlapTimes).toEqual({ [BOOKED.performanceId]: { leave: "19:45", arrive: "20:15" } });
});

/**
 * Batch 4 part B2 item 1 (25 Dec 2026): applied to a show, then booked for
 * another one at the same time. The card of the open application says "You
 * are now booked for {show} at this time. Say when you are free." with
 * "Give your times", which opens the same two-times step and sends the
 * times to POST /api/artist-overlap. T8: /api/artists/me (the open
 * application), GET and POST /api/artist-overlap are mocked; nothing is
 * written. The same throwaway artist as above.
 */
test("[B4-B2 item 1] booked since applying: the card asks for the times, Give your times opens the step and sends them @needs-db", async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
  const { csrfToken } = (await (await page.request.get("/api/auth/csrf/")).json()) as { csrfToken: string };
  await page.request.post("/api/auth/callback/credentials/", { form: { csrfToken, identifier: EMAIL, password: PASSWORD, json: "true" } });
  const events = (await (await page.request.get("/api/events")).json()) as Array<{ id: string; title: string }>;
  const jaipur = events.find((e) => e.title === JAIPUR_EVENT_TITLE);
  expect(jaipur, "the Jaipur card is on QA").toBeTruthy();
  const eventId = jaipur!.id;

  await page.route("**/api/artists/me", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    const json = await res.json();
    json.applications = [{ id: "e2e-b2-app", status: "PENDING", event: { id: eventId, title: JAIPUR_EVENT_TITLE } }, ...(json.applications ?? [])];
    await route.fulfill({ response: res, json });
  });
  const posts: Array<Record<string, unknown>> = [];
  await page.route("**/api/artist-overlap", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { [eventId]: [{ status: "NEEDS_TIMES", show: BOOKED.title, expiresAt: "" }] } });
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    posts.push(body);
    if (!body.overlapTimes) {
      return route.fulfill({ status: 409, json: { error: "You already have a show at this time", code: "ARTIST_OVERLAP_TIMES", newShow: NEW_SHOW, shows: [BOOKED] } });
    }
    return route.fulfill({ status: 201, json: { status: "PENDING" } });
  });

  const card = page.locator(`[data-afa-browse-event="${eventId}"]`);
  const box = card.locator("[data-afa-overlap-card]");
  await openArtistEventsAllCities(page, box);
  await expect(box.locator('[data-afa-overlap-status="NEEDS_TIMES"]')).toHaveText("You are now booked for E2E Booked Show at this time. Say when you are free.");
  const give = box.locator("[data-afa-overlap-give-times]");
  await expect(give).toHaveText("Give your times");
  const gb = await give.boundingBox();
  expect(gb!.height, "44 px tap target").toBeGreaterThanOrEqual(44);
  const cb = await card.boundingBox();
  expect(cb!.x + cb!.width, "no sideways scroll").toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await hideFloatingOverlays(page);
  await box.screenshot({ path: test.info().outputPath(`artist-overlap-needs-times-${isMobile ? 390 : 1440}.png`), animations: "disabled" }); // no baseline yet: becomes expectIsolatedShot once its picture is committed

  await give.click();
  const step = card.locator("[data-afa-overlap-step]");
  await expect(step).toBeVisible();
  await expect(step.locator("[data-afa-overlap-booked]")).toContainText("E2E Booked Show");
  await step.locator("[data-afa-overlap-leave]").fill("19:45");
  await step.locator("[data-afa-overlap-arrive]").fill("20:15");
  await step.locator("[data-afa-overlap-send]").click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[0]).toEqual({ eventId });
  expect(posts[1]).toEqual({ eventId, overlapTimes: { [BOOKED.performanceId]: { leave: "19:45", arrive: "20:15" } } });
});
