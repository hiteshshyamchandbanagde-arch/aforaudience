import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { deleteRegisteredTestUsers } from "./helpers/cleanup";
import { withQaDb } from "./helpers/qa-db";
import { PHONE } from "./helpers/viewports";

/**
 * BUG-2612-045 (21 Dec) - sign-out in the installed PWA left the Chrome tab
 * signed in (/profile still showed the old account) and /register rendered
 * with a SIGN OUT header.
 *
 * With the service worker active: sign in -> /profile (so the worker has
 * seen it) -> Log out -> a full page load of / -> /api/auth/session has no
 * user, /profile goes to /login, /register shows the form. A second tab of
 * the same context (the "Chrome tab") is signed out too. Also: signed-in
 * pages carry Cache-Control: no-store, and a signed-in visit to /register
 * goes home.
 *
 * One throwaway e2e.<digits>@example.com account made in the QA database,
 * deleted in afterAll (T6/T8). Phone width (the Log out row lives in the
 * mobile profile hub). @needs-db
 */

test.use({ viewport: PHONE });

const createdEmails: string[] = [];
test.afterAll(async () => {
  await deleteRegisteredTestUsers(createdEmails);
});

async function insertUser() {
  const stamp = `${Date.now()}${randomInt(1000, 10000)}`;
  const email = `e2e.${stamp}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const id = `e2esignout${randomBytes(8).toString("hex")}`;
  const hash = await bcrypt.hash(password, 10);
  createdEmails.push(email);
  await withQaDb((client) =>
    client.query(
      `INSERT INTO "User" (id, name, "displayName", email, password, role, "isVerified", "onboardedAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AUDIENCE', true, now(), now())`,
      [id, `e2e_so${stamp.slice(-10)}`, "E2E Signout", email, hash],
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

async function sessionUser(page: Page): Promise<unknown> {
  const res = await page.request.get("/api/auth/session/");
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { user?: unknown })?.user ?? null;
}

async function swActive(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 15_000))]);
    return Boolean(reg && reg.active);
  });
}

test("[BUG-2612-045] sign-out with the service worker active ends the session everywhere @needs-db", async ({ page, context, baseURL }) => {
  const user = await insertUser();
  await signIn(page, baseURL, user.email, user.password);

  await page.goto("/profile/");
  expect(await swActive(page), "the service worker is active").toBe(true);
  // Reload so the worker controls the page and sees /profile.
  await page.reload();
  expect(await sessionUser(page)).not.toBeNull();

  // Signed-in pages are no-store for the browser cache.
  const profileRes = await page.request.get("/profile/");
  expect(profileRes.headers()["cache-control"] ?? "").toContain("no-store");

  // A signed-in /register goes home instead of rendering the form.
  await page.goto("/register/");
  await expect(page).toHaveURL((u) => u.pathname === "/");

  // The "Chrome tab": a second window on the same origin, signed in.
  const tab = await context.newPage();
  await tab.goto("/profile/");

  await page.goto("/profile/");
  await page.getByRole("button", { name: "Log out" }).filter({ visible: true }).first().click();
  await page.waitForURL((u) => u.pathname === "/", { timeout: 25_000 });

  expect(await sessionUser(page)).toBeNull();
  await page.goto("/profile/");
  await expect(page).toHaveURL(/\/login\/?/, { timeout: 25_000 });
  await page.goto("/register/");
  await expect(page).toHaveURL(/\/register\/?/);
  await expect(page.locator('input[name="email"]')).toBeVisible({ timeout: 25_000 });

  // The other window is signed out too: reloading /profile goes to /login.
  await tab.reload();
  await expect(tab).toHaveURL(/\/login\/?/, { timeout: 25_000 });
  await tab.close();
});
