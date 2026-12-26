import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { Browser, BrowserContext } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { withQaDb } from "./helpers/qa-db";
import { markFirstVisitDone } from "./helpers/first-visit";

/**
 * 26 Dec 2026 - overlapping shows and a changed show against the REAL routes
 * and the QA database. Nothing is mocked: the other overlap specs mock
 * GET /api/events/[id]/overlaps, and that route answered 500 every time
 * ("Unknown field stageName") without any test noticing.
 *
 * 1. An artist applies to two shows at the same time. A confirms. B is told
 *    the artist must give their times and can't approve. The artist gives the
 *    times, A sees the request on their page and approves, B approves.
 * 2. The organiser changes a booked show: earlier is refused, more than 45
 *    minutes later asks first, then the artist's data holds the Stay / Leave
 *    offer; Stay closes it.
 *
 * T8 / S2: one artist and two organisers of the spec's own (no phone, no push
 * subscription), created here and deleted after with their shows.
 */
const PASSWORD = randomBytes(18).toString("base64url");
const RUN = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
const id = (k: string) => `e2eovr${k}${RUN}`;
const email = (k: string) => `e2e.ovr.${k}.${RUN}@example.com`;
const A_TITLE = `E2E Real Overlap A ${RUN}`;
const B_TITLE = `E2E Real Overlap B ${RUN}`;
const C_TITLE = `E2E Real Change C ${RUN}`;

async function addShow(key: string, title: string, org: string, start: string, end: string, days: number) {
  await withQaDb((db) =>
    db.query(
      `INSERT INTO "Event" (id, "organiserId", "venueId", title, description, type, status, date, "startTime", "endTime", "isFree", "totalSeats", "availableSeats", "maxSeatsPerBooking", "applicationApprovalMode", "updatedAt")
       VALUES ($1, $2, 'qa-venue-08', $3, 'Created and deleted by overlap-real-flow.', 'OPEN_MIC', 'APPROVED',
               date_trunc('day', now()) + ($6 || ' days')::interval, $4, $5, true, 50, 50, 4, 'MANUAL', now())`,
      [id(key), id(org), title, start, end, String(days)]
    )
  );
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(PASSWORD, 12);
  await withQaDb(async (db) => {
    for (const [k, role, name] of [["art", "ARTIST", "E2E Real Artist"], ["oa", "ORGANISER", "E2E Real Organiser A"], ["ob", "ORGANISER", "E2E Real Organiser B"]]) {
      await db.query(
        `INSERT INTO "User" (id, name, "displayName", email, password, role, "isVerified", "isApproved", "onboardedAt", "updatedAt")
         VALUES ($1, $1, $2, $3, $4, $5::"Role", true, true, now(), now())`,
        [id(k), name, email(k), hash, role]
      );
    }
    await db.query(`INSERT INTO "Artist" (id, "userId") VALUES ($1, $1)`, [id("art")]);
    await db.query(`INSERT INTO "Organiser" (id, "userId", "orgName", "isApproved") VALUES ($1, $1, 'E2E Real Org A', true), ($2, $2, 'E2E Real Org B', true)`, [id("oa"), id("ob")]);
  });
  await addShow("a", A_TITLE, "oa", "18:00", "20:00", 60);
  await addShow("b", B_TITLE, "ob", "19:00", "21:00", 60);
  await addShow("c", C_TITLE, "oa", "18:00", "20:00", 70);
});

test.afterAll(async () => {
  await withQaDb(async (db) => {
    const shows = [id("a"), id("b"), id("c")];
    const users = [id("art"), id("oa"), id("ob")];
    await db.query(`DELETE FROM "ArtistOverlapRequest" WHERE "artistId" = $1`, [id("art")]);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = ANY($1::text[])`, [shows]);
    await db.query(`DELETE FROM "Application" WHERE "eventId" = ANY($1::text[])`, [shows]);
    await db.query(`DELETE FROM "Event" WHERE id = ANY($1::text[])`, [shows]);
    await db.query(`DELETE FROM "Artist" WHERE id = $1`, [id("art")]);
    await db.query(`DELETE FROM "Organiser" WHERE id = ANY($1::text[])`, [users]);
    await db.query(`DELETE FROM "User" WHERE id = ANY($1::text[])`, [users]);
  });
});

async function signIn(browser: Browser, baseURL: string | undefined, key: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  await markFirstVisitDone(ctx);
  const { csrfToken } = (await (await ctx.request.get("/api/auth/csrf/")).json()) as { csrfToken: string };
  await ctx.request.post("/api/auth/callback/credentials/", { form: { csrfToken, identifier: email(key), password: PASSWORD, json: "true" } });
  expect(((await (await ctx.request.get("/api/auth/session/")).json()) as { user?: unknown }).user, `${key} signed in`).toBeTruthy();
  return ctx;
}

test("[batch 4 B] real routes: booked by A since applying, times given, A approves on the page, then B can approve @needs-db", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const artist = await signIn(browser, baseURL, "art");
  const orgA = await signIn(browser, baseURL, "oa");
  const orgB = await signIn(browser, baseURL, "ob");
  try {
    const apply = async (key: string) => {
      const r = await artist.request.post("/api/applications/", { data: { eventId: id(key), message: "e2e" } });
      expect(r.status(), await r.text()).toBe(201);
      return ((await r.json()) as { id: string }).id;
    };
    const appA = await apply("a");
    const appB = await apply("b");
    const approve = (org: BrowserContext, app: string) => org.request.patch(`/api/applications/${app}/`, { data: { status: "APPROVED", compensationType: "FREE" } });
    const first = await approve(orgA, appA);
    expect(first.status(), await first.text()).toBe(200);

    // B: the artist must give their times; no name of A's show anywhere.
    const forB = await orgB.request.get(`/api/events/${id("b")}/overlaps/`);
    expect(forB.status(), await forB.text()).toBe(200);
    const listB = await forB.json();
    expect(listB.asNew.map((o: { status: string; artistName: string }) => [o.status, o.artistName])).toEqual([["NEEDS_TIMES", "E2E Real Artist"]]);
    expect(JSON.stringify(listB)).not.toContain(A_TITLE);
    const early = await approve(orgB, appB);
    expect(early.status()).toBe(409);
    expect((await early.json()).code).toBe("ARTIST_OVERLAP");

    // The artist: told so, gives the two times.
    const mine = await (await artist.request.get("/api/artist-overlap/")).json();
    expect(mine[id("b")]?.[0]).toMatchObject({ status: "NEEDS_TIMES", show: A_TITLE });
    const step = await artist.request.post("/api/artist-overlap/", { data: { eventId: id("b") } });
    expect(step.status()).toBe(409);
    const stepBody = await step.json();
    expect(stepBody.code).toBe("ARTIST_OVERLAP_TIMES");
    const perf = stepBody.shows[0].performanceId as string;
    const sent = await artist.request.post("/api/artist-overlap/", { data: { eventId: id("b"), overlapTimes: { [perf]: { leave: "19:45", arrive: "20:15" } } } });
    expect(sent.status(), await sent.text()).toBe(201);

    // A sees the request on the page, both times, not B's name, and approves.
    const pageA = await orgA.newPage();
    await pageA.goto(`/dashboard/organiser/events/${id("a")}/`);
    const panel = pageA.locator("[data-afa-overlap-request]");
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText("E2E Real Artist");
    await expect(panel).toContainText("7:45 pm");
    await expect(panel).toContainText("8:15 pm");
    await expect(pageA.getByText(B_TITLE)).toHaveCount(0);
    const asked = (await (await orgA.request.get(`/api/events/${id("a")}/overlaps/`)).json()).asBooked[0] as { requestId: string };
    expect((await orgB.request.patch(`/api/artist-overlap/${asked.requestId}/`, { data: { decision: "APPROVE" } })).status(), "only A may answer").toBe(403);
    await panel.locator("[data-afa-overlap-approve]").click();
    await expect(pageA.locator('[data-afa-overlap-request="APPROVED"]')).toBeVisible({ timeout: 20_000 });

    // B may approve now; the slot remembers what the artist agreed to.
    const ok = await approve(orgB, appB);
    expect(ok.status(), await ok.text()).toBe(200);
    const rows = await withQaDb(async (db) => (await db.query(`SELECT "agreedStartAt" FROM "Performance" WHERE "eventId" = $1 AND "cancelledAt" IS NULL`, [id("b")])).rows);
    expect(rows.length).toBe(1);
    expect(rows[0].agreedStartAt).toBeTruthy();
  } finally {
    await Promise.all([artist.close(), orgA.close(), orgB.close()]);
  }
});

test("[batch 4 C] real routes: an earlier start is refused, a move of an hour gives the artist Stay or Leave @needs-db", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const artist = await signIn(browser, baseURL, "art");
  const org = await signIn(browser, baseURL, "oa");
  try {
    await withQaDb((db) => db.query(`INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration) VALUES ($1, $1, $2, 1, 10)`, [id("c"), id("art")]));
    const change = (data: Record<string, unknown>) => org.request.patch(`/api/events/${id("c")}/`, { data });
    const earlier = await change({ startTime: "17:00" });
    expect(earlier.status(), await earlier.text()).toBe(409);
    expect((await earlier.json()).code).toBe("EARLIER_START_BLOCKED");
    const ask = await change({ startTime: "19:00", endTime: "21:00" });
    expect(ask.status(), await ask.text()).toBe(409);
    expect(await ask.json()).toMatchObject({ code: "SCHEDULE_REFUND_CONFIRM", artists: 1, count: 0 });
    const saved = await change({ startTime: "19:00", endTime: "21:00", confirmScheduleRefund: true });
    expect(saved.status(), await saved.text()).toBe(200);

    const offer = async () => {
      const me = await (await artist.request.get("/api/artists/me/")).json();
      return (me.performances as Array<{ id: string; changeOffer: { open: boolean; kind?: string; money?: string } }>).find((p) => p.id === id("c"))!.changeOffer;
    };
    expect(await offer()).toMatchObject({ open: true, kind: "schedule_changed", money: "none" });
    const stay = await artist.request.post(`/api/performances/${id("c")}/keep-schedule/`, { data: {} });
    expect(stay.status(), await stay.text()).toBe(200);
    expect((await offer()).open).toBe(false);
  } finally {
    await withQaDb((db) => db.query(`DELETE FROM "Performance" WHERE id = $1`, [id("c")]));
    await withQaDb((db) => db.query(`UPDATE "Event" SET "startTime" = '18:00', "endTime" = '20:00', "scheduleChangedAt" = NULL WHERE id = $1`, [id("c")]));
    await Promise.all([artist.close(), org.close()]);
  }
});
