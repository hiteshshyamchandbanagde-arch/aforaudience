import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { deleteRegisteredTestUsers } from "./helpers/cleanup";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-018 part B (20 Dec) - partners (venue owner, organiser, artist)
 * must have a phone (Hitesh); 22 Dec: it must be VERIFIED, always - no
 * unverified fallback. A Google user with no phone could apply as a
 * venue owner with no prompt. Now:
 * - /profile has a Mobile row: "No mobile number" + Add / masked number +
 *   Verified or Not verified + Change; Add opens AddPhoneCard inline.
 * - Apply (all three cards) first asks for the number (AddPhoneCard), then
 *   carries on with the application without losing the form.
 * - The apply APIs refuse 403 PHONE_REQUIRED without a verified one (an
 *   unverified saved number is refused too); a verified one is allowed.
 * - SMS OTP off: the step shows "Phone verification is temporarily
 *   unavailable..." (mocked with page.route, QA's switch is never touched);
 *   the API side of SMS-off is covered by scripts/partner-phone.test.ts.
 *
 * Throwaway e2e.<digits>@example.com AUDIENCE accounts made in the QA
 * database (phone NULL, onboarded), deleted in afterAll with their
 * Organiser rows and PHONE_ADD Otp rows (T6). 70000006xx test numbers; QA's
 * OTP provider is mock and returns the code (devOtp), so no SMS goes out.
 * Needs SMS OTP ON and launch wave W2 open on QA: orchestrator block checks
 * "sms-otp-on" and "launch-waves-open" (T8). Runs at 390 and 1440.
 * @needs-db
 */

const createdEmails: string[] = [];
const createdIds: string[] = [];
const usedPhones: string[] = [];

test.afterAll(async () => {
  if (createdIds.length) {
    await withQaDb(async (c) => {
      await c.query(`DELETE FROM "Organiser" WHERE "userId" = ANY($1::text[])`, [createdIds]);
      await c.query(`DELETE FROM "VenueOwner" WHERE "userId" = ANY($1::text[])`, [createdIds]);
    }).catch(() => {});
  }
  await deleteRegisteredTestUsers(createdEmails);
  if (usedPhones.length) {
    await withQaDb((client) => client.query(`DELETE FROM "Otp" WHERE phone = ANY($1::text[])`, [usedPhones])).catch(() => {});
  }
});

/** A 70000006xx number no QA user has yet; returns the 10 digits. */
async function freeTestNumber(): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const digits = `70000006${String(randomInt(0, 100)).padStart(2, "0")}`;
    const phone = `+91${digits}`;
    if (usedPhones.includes(phone)) continue;
    const taken = await withQaDb(async (c) => (await c.query(`SELECT 1 FROM "User" WHERE phone = $1`, [phone])).rowCount);
    if (!taken) {
      usedPhones.push(phone);
      return digits;
    }
  }
  throw new Error("no free 70000006xx test number on QA");
}

async function insertNoPhoneUser(opts: { phone?: string; isVerified?: boolean } = {}) {
  const stamp = `${Date.now()}${randomInt(1000, 10000)}`;
  const email = `e2e.${stamp}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const id = `e2eptnph${randomBytes(8).toString("hex")}`;
  const hash = await bcrypt.hash(password, 10);
  createdEmails.push(email);
  createdIds.push(id);
  await withQaDb((client) =>
    client.query(
      `INSERT INTO "User" (id, name, "displayName", email, phone, password, role, "isVerified", "onboardedAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $6, $5, 'AUDIENCE', $7, now(), now())`,
      [id, `e2e_q${stamp.slice(-12)}`, "E2E Partner Phone", email, hash, opts.phone ?? null, opts.isVerified ?? false],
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

async function userRow(id: string) {
  return withQaDb(async (c) => (await c.query(`SELECT phone, "isVerified" FROM "User" WHERE id = $1`, [id])).rows[0] as { phone: string | null; isVerified: boolean });
}

async function organiserFor(id: string) {
  return withQaDb(async (c) => (await c.query(`SELECT "orgName" FROM "Organiser" WHERE "userId" = $1`, [id])).rows[0] as { orgName: string } | undefined);
}

/** Fill the number in an AddPhoneCard, send, read the dev OTP, verify. */
async function addNumberByCode(card: ReturnType<Page["getByTestId"]>, digits: string) {
  await card.getByLabel("Mobile number").fill(digits);
  await card.getByRole("button", { name: "Send code" }).click();
  const devOtp = card.getByTestId("add-phone-dev-otp");
  await expect(devOtp).toBeVisible();
  const code = ((await devOtp.locator("strong").textContent()) ?? "").trim();
  expect(code).toMatch(/^\d{6}$/);
  await card.getByPlaceholder("6-digit code").fill(code);
  await card.getByRole("button", { name: "Verify", exact: true }).click();
}

const mask = (digits: string) => `+91 ${digits.slice(0, 2)}xxx xx${digits.slice(7)}`;

test("[BUG-2612-018 B] no-phone user: Apply as Organiser asks for the number first, then the application submits @needs-db", async ({ page, isMobile, baseURL }) => {
  await useRuleViewport(page, isMobile);
  const user = await insertNoPhoneUser();
  await signIn(page, baseURL, user.email, user.password);
  const digits = await freeTestNumber();

  await page.goto("/profile/");
  const row = page.getByTestId("profile-mobile-row");
  await expect(row.getByTestId("profile-mobile-status")).toHaveText("No mobile number");
  await expect(row.getByTestId("profile-mobile-action")).toHaveText("Add");

  const orgCard = page.locator("#apply-organiser");
  const orgName = `E2E Phone Org ${randomInt(1000, 10000)}`;
  await orgCard.getByTestId("org-name-input").fill(orgName);
  await orgCard.getByRole("button", { name: "Apply" }).click();

  const step = page.getByTestId("partner-phone-step-organiser");
  await expect(step).toBeVisible();
  await expect(step.getByText("Venue owners, organisers and artists need a verified mobile number so audiences and partners can reach you.")).toBeVisible();
  // Nothing created yet, and the typed form is kept.
  expect(await organiserFor(user.id)).toBeUndefined();
  await expect(orgCard.getByTestId("org-name-input")).toHaveValue(orgName);
  await page.screenshot({ path: test.info().outputPath(`partner-phone-step-${isMobile ? 390 : 1440}.png`), fullPage: false });

  await addNumberByCode(step.getByTestId("add-phone-card"), digits);

  // The application carries on by itself after the number is verified.
  await expect(page.getByText(/Application submitted/)).toBeVisible();
  await expect(step).toHaveCount(0);
  expect(await organiserFor(user.id)).toEqual({ orgName });
  expect(await userRow(user.id)).toEqual({ phone: `+91${digits}`, isVerified: true });
  await expect(row.getByTestId("profile-mobile-status")).toHaveText(`${mask(digits)} · Verified`);
  await expect(row.getByTestId("profile-mobile-action")).toHaveText("Change");
});

test("[BUG-2612-018 B] Profile Mobile row: Add -> verify by code -> Verified @needs-db", async ({ page, isMobile, baseURL }) => {
  await useRuleViewport(page, isMobile);
  const user = await insertNoPhoneUser();
  await signIn(page, baseURL, user.email, user.password);
  const digits = await freeTestNumber();

  await page.goto("/profile/");
  const row = page.getByTestId("profile-mobile-row");
  await expect(row.getByTestId("profile-mobile-status")).toHaveText("No mobile number");
  await row.getByTestId("profile-mobile-action").click();
  const card = row.getByTestId("add-phone-card");
  // Always the code flow (no save-number variant since 22 Dec).
  await expect(card.getByRole("button", { name: "Send code" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath(`profile-mobile-row-${isMobile ? 390 : 1440}.png`), fullPage: false });

  await addNumberByCode(card, digits);

  await expect(row.getByTestId("profile-mobile-status")).toHaveText(`${mask(digits)} · Verified`);
  await expect(card).toHaveCount(0);
  expect(await userRow(user.id)).toEqual({ phone: `+91${digits}`, isVerified: true });

  // Reload: the row reads the saved state.
  await page.reload();
  await expect(page.getByTestId("profile-mobile-status")).toHaveText(`${mask(digits)} · Verified`);
});

test("[BUG-2612-018 B] apply APIs refuse a no-phone user (403 PHONE_REQUIRED); save-without-code is 404 while SMS OTP is on @needs-db", async ({ page, baseURL }) => {
  const user = await insertNoPhoneUser();
  await signIn(page, baseURL, user.email, user.password);

  for (const [path, data] of [
    ["/api/organisers/apply/", { orgName: "E2E No Phone Org" }],
    ["/api/venue-owners/apply/", {}],
    ["/api/artists/apply/", { genre: ["Stand-up Comedy"] }],
  ] as const) {
    const res = await page.request.post(path, { data });
    expect(res.status(), path).toBe(403);
    expect((await res.json()).code, path).toBe("PHONE_REQUIRED");
  }
  expect(await organiserFor(user.id)).toBeUndefined();

  const save = await page.request.post("/api/users/me/phone/", { data: { phone: "7000000699" } });
  expect(save.status()).toBe(404);
  expect(await userRow(user.id)).toEqual({ phone: null, isVerified: false });
});

test("[BUG-2612-018 B] unverified saved number is refused (403 PHONE_REQUIRED); a verified number may apply @needs-db", async ({ page, baseURL }) => {
  const unverified = await insertNoPhoneUser({ phone: `+91${await freeTestNumber()}`, isVerified: false });
  await signIn(page, baseURL, unverified.email, unverified.password);
  const refused = await page.request.post("/api/organisers/apply/", { data: { orgName: "E2E Unverified Org" } });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).code).toBe("PHONE_REQUIRED");
  expect(await organiserFor(unverified.id)).toBeUndefined();

  await page.context().clearCookies();
  const verified = await insertNoPhoneUser({ phone: `+91${await freeTestNumber()}`, isVerified: true });
  await signIn(page, baseURL, verified.email, verified.password);
  const orgName = `E2E Verified Org ${randomInt(1000, 10000)}`;
  const allowed = await page.request.post("/api/organisers/apply/", { data: { orgName } });
  expect(allowed.status()).toBe(200);
  expect(await organiserFor(verified.id)).toEqual({ orgName });
});

test("[BUG-2612-018 B] SMS OTP off: apply shows the 'temporarily unavailable' blocker, never submits @needs-db", async ({ page, isMobile, baseURL }) => {
  await useRuleViewport(page, isMobile);
  const user = await insertNoPhoneUser();
  await signIn(page, baseURL, user.email, user.password);
  // T8: the spec owns the switch state - mock the public flag, never flip QA's.
  await page.route("**/api/auth/sms-otp**", (route) => route.fulfill({ json: { enabled: false } }));

  await page.goto("/profile/");
  const row = page.getByTestId("profile-mobile-row");
  await expect(row.getByTestId("profile-mobile-status")).toHaveText("No mobile number");
  await expect(row.getByTestId("profile-mobile-action")).toHaveCount(0);
  await expect(row.getByTestId("profile-mobile-unavailable")).toHaveText(
    "Phone verification is temporarily unavailable. Please try again later or contact us.",
  );

  const orgCard = page.locator("#apply-organiser");
  await orgCard.getByTestId("org-name-input").fill("E2E SMS Off Org");
  await orgCard.getByRole("button", { name: "Apply" }).click();
  const blocker = page.getByTestId("partner-phone-unavailable-organiser");
  await expect(blocker).toHaveText("Phone verification is temporarily unavailable. Please try again later or contact us.");
  await expect(page.getByTestId("partner-phone-step-organiser").getByTestId("add-phone-card")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath(`partner-phone-sms-off-${isMobile ? 390 : 1440}.png`), fullPage: false });
  expect(await organiserFor(user.id)).toBeUndefined();
});
