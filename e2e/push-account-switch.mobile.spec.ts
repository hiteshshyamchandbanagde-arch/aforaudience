import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { deleteRegisteredTestUsers } from "./helpers/cleanup";
import { withQaDb } from "./helpers/qa-db";
import { PHONE } from "./helpers/viewports";

/**
 * BUG-2612-048 (21 Dec) - one phone, two accounts: after a sign-out and a
 * different sign-in, the device's PushSubscription row stayed with the
 * previous user, so the new user's pushes never arrived (Nord 2T).
 *
 * The browser's push subscription is stubbed (a fixed mock endpoint on
 * PushManager.prototype; no real push service is involved) and permission
 * is granted. User A signs in -> the app registers the endpoint for A ->
 * A logs out from /profile -> the row is released -> user B signs in on the
 * same context -> the row belongs to B and A has none for that endpoint.
 *
 * Two throwaway e2e.<digits>@example.com accounts made in the QA database
 * and deleted in afterAll (PushSubscription cascades) - T6/T8, no persona
 * state touched. Phone width only (the Log out row lives in the mobile
 * profile hub). @needs-db
 */

test.use({ viewport: PHONE });

const createdEmails: string[] = [];
test.afterAll(async () => {
  await deleteRegisteredTestUsers(createdEmails);
});

async function insertUser(tag: string) {
  const stamp = `${Date.now()}${randomInt(1000, 10000)}`;
  const email = `e2e.${stamp}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const id = `e2epush${tag}${randomBytes(8).toString("hex")}`;
  const hash = await bcrypt.hash(password, 10);
  createdEmails.push(email);
  await withQaDb((client) =>
    client.query(
      `INSERT INTO "User" (id, name, "displayName", email, password, role, "isVerified", "onboardedAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AUDIENCE', true, now(), now())`,
      [id, `e2e_push${stamp.slice(-10)}`, `E2E Push ${tag}`, email, hash],
    ),
  );
  return { id, email, password };
}

async function signIn(page: Page, baseURL: string | undefined, email: string, password: string) {
  const csrf = (await (await page.request.get("/api/auth/csrf/")).json()) as { csrfToken: string };
  await page.request.post("/api/auth/callback/credentials/", {
    form: { csrfToken: csrf.csrfToken, identifier: email, password, callbackUrl: baseURL ?? "/", json: "true" },
    maxRedirects: 0,
  });
}

async function stubPush(context: BrowserContext, endpoint: string) {
  await context.grantPermissions(["notifications"]);
  await context.addInitScript((ep) => {
    const fake = {
      endpoint: ep,
      expirationTime: null,
      toJSON: () => ({ endpoint: ep, expirationTime: null, keys: { p256dh: "BE2Ep256dhStubKeyForTests", auth: "e2eAuthStub" } }),
      unsubscribe: async () => true,
    };
    // grantPermissions alone is not enough: headless Chromium still reports
    // Notification.permission as "denied", so relinkPushSubscription()
    // returned before saving anything (FIX-3, 21 Dec). A real phone that
    // granted permission reports "granted"; the stub says the same.
    if (typeof Notification !== "undefined") {
      Object.defineProperty(Notification, "permission", { get: () => "granted", configurable: true });
    }
    if (typeof PushManager !== "undefined") {
      PushManager.prototype.getSubscription = async () => fake as unknown as PushSubscription;
      PushManager.prototype.subscribe = async () => fake as unknown as PushSubscription;
    }
  }, endpoint);
}

async function ownersOf(endpoint: string): Promise<string[]> {
  return withQaDb(async (c) =>
    (await c.query(`SELECT "userId" FROM "PushSubscription" WHERE endpoint = $1`, [endpoint])).rows.map((r) => r.userId as string),
  );
}

test("[BUG-2612-048] account switch on one device moves the push subscription to the new user @needs-db", async ({ page, context, baseURL }) => {
  const endpoint = `https://push.e2e.invalid/bug-2612-048/${randomBytes(12).toString("hex")}`;
  const a = await insertUser("a");
  const b = await insertUser("b");
  await stubPush(context, endpoint);

  // A signs in: the signed-in app load registers this device for A.
  await signIn(page, baseURL, a.email, a.password);
  await page.goto("/profile/");
  await expect.poll(() => ownersOf(endpoint), { timeout: 25_000 }).toEqual([a.id]);

  // A logs out from the profile hub: the row is released server-side.
  await page.getByRole("button", { name: "Log out" }).filter({ visible: true }).first().click();
  await page.waitForURL((u) => u.pathname === "/" || u.pathname === "", { timeout: 25_000 });
  await expect.poll(() => ownersOf(endpoint), { timeout: 15_000 }).toEqual([]);

  // B signs in on the same device: the row now belongs to B only.
  await signIn(page, baseURL, b.email, b.password);
  await page.goto("/");
  await expect.poll(() => ownersOf(endpoint), { timeout: 25_000 }).toEqual([b.id]);
  const forA = await withQaDb(async (c) =>
    (await c.query(`SELECT count(*)::int AS n FROM "PushSubscription" WHERE endpoint = $1 AND "userId" = $2`, [endpoint, a.id])).rows[0].n as number,
  );
  expect(forA).toBe(0);
});
