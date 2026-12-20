import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./helpers/test";
import { deleteRegisteredTestUsers } from "./helpers/cleanup";
import { withQaDb } from "./helpers/qa-db";
import { useRuleViewport } from "./helpers/viewports";

/**
 * BUG-2612-018 part A (20 Dec) - a user with no phone on file (a Google
 * sign-up) had no way to add one, so with SMS OTP ON every phone-gated
 * action was a dead end. /verify-phone now shows AddPhoneCard: +91 number
 * -> Send code -> code -> Verify, and the number is only saved after a
 * correct code (POST /api/users/me/phone/{request,verify}).
 *
 * Throwaway e2e.<digits>@example.com accounts made straight in the QA
 * database (phone NULL, isVerified false, onboarded so the welcome sequence
 * stays out of the way), deleted in afterAll with their PHONE_ADD Otp rows
 * (T6). Numbers are 70000005xx test numbers; the QA OTP provider is mock
 * and returns the code (devOtp), so no SMS goes out. Runs at 390 and 1440.
 * Needs QA's PlatformSettings.smsOtpEnabled ON (it is on QA; with it off
 * /verify-phone just redirects and the endpoints 404).
 * @needs-db
 */

const createdEmails: string[] = [];
const usedPhones: string[] = [];

test.afterAll(async () => {
  await deleteRegisteredTestUsers(createdEmails);
  if (usedPhones.length) {
    await withQaDb((client) => client.query(`DELETE FROM "Otp" WHERE phone = ANY($1::text[])`, [usedPhones])).catch(() => {});
  }
});

/** A 70000005xx number no QA user has yet; returns the 10 digits. */
async function freeTestNumber(): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const digits = `70000005${String(randomInt(0, 100)).padStart(2, "0")}`;
    const phone = `+91${digits}`;
    if (usedPhones.includes(phone)) continue;
    const taken = await withQaDb(async (c) => (await c.query(`SELECT 1 FROM "User" WHERE phone = $1`, [phone])).rowCount);
    if (!taken) {
      usedPhones.push(phone);
      return digits;
    }
  }
  throw new Error("no free 70000005xx test number on QA");
}

async function insertUser(phone: string | null) {
  const stamp = `${Date.now()}${randomInt(1000, 10000)}`;
  const email = `e2e.${stamp}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const id = `e2eaddph${randomBytes(8).toString("hex")}`;
  const hash = await bcrypt.hash(password, 10);
  createdEmails.push(email);
  await withQaDb((client) =>
    client.query(
      `INSERT INTO "User" (id, name, "displayName", email, phone, password, role, "isVerified", "onboardedAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, 'AUDIENCE', false, now(), now())`,
      [id, `e2e_p${stamp.slice(-12)}`, "E2E Add Phone", email, phone, hash],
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

async function smsOtpOnInQa() {
  return withQaDb(async (c) => (await c.query(`SELECT "smsOtpEnabled" FROM "PlatformSettings" WHERE id = 'singleton'`)).rows[0]?.smsOtpEnabled === true);
}

test("[BUG-2612-018] no phone on file: add a number on /verify-phone, verify by code, land on next @needs-db", async ({ page, isMobile, baseURL }) => {
  expect(await smsOtpOnInQa(), "QA PlatformSettings.smsOtpEnabled must be ON for this flow").toBe(true);
  await useRuleViewport(page, isMobile);
  const user = await insertUser(null);
  await signIn(page, baseURL, user.email, user.password);
  const digits = await freeTestNumber();

  await page.goto("/verify-phone/?next=/events/");
  const card = page.getByTestId("add-phone-card");
  await expect(card).toBeVisible();
  await expect(page.getByText("Add your mobile number — we'll text you a one-time code.")).toBeVisible();
  await expect(page.getByText("your number on file")).toHaveCount(0);
  const input = card.getByLabel("Mobile number");
  await expect(input).toBeVisible();
  const send = card.getByRole("button", { name: "Send code" });
  await expect(send).toBeEnabled();

  await input.fill(digits);
  // #835: name the cause when no dev OTP shows (status + body of the request).
  const [sendRes] = await Promise.all([
    // trailingSlash: true -> the first hop is a 308 to .../request/; wait for the final answer.
    page.waitForResponse((r) => r.url().includes("/api/users/me/phone/request") && r.request().method() === "POST" && (r.status() < 300 || r.status() >= 400)),
    send.click(),
  ]);
  const sendResult = `POST /api/users/me/phone/request -> ${sendRes.status()} ${await sendRes.text().catch(() => "")}`;
  test.info().annotations.push({ type: "phone-request", description: sendResult });
  const devOtp = card.getByTestId("add-phone-dev-otp");
  await expect(devOtp, sendResult).toBeVisible();
  const code = ((await devOtp.locator("strong").textContent()) ?? "").trim();
  expect(code).toMatch(/^\d{6}$/);
  // Nothing saved before the code is checked.
  expect(await userRow(user.id)).toEqual({ phone: null, isVerified: false });

  await card.getByPlaceholder("6-digit code").fill(code);
  await card.getByRole("button", { name: "Verify", exact: true }).click();

  await expect(page).toHaveURL(/\/events\/?$/);
  await expect(page.getByRole("status", { name: "Verify your phone", exact: true })).toHaveCount(0);
  expect(await userRow(user.id)).toEqual({ phone: `+91${digits}`, isVerified: true });
});

test("[BUG-2612-018] a number already on another account is refused and nothing changes @needs-db", async ({ page, isMobile, baseURL }) => {
  expect(await smsOtpOnInQa(), "QA PlatformSettings.smsOtpEnabled must be ON for this flow").toBe(true);
  await useRuleViewport(page, isMobile);
  const digits = await freeTestNumber();
  await insertUser(`+91${digits}`); // the other account that owns the number
  const user = await insertUser(null);
  await signIn(page, baseURL, user.email, user.password);

  await page.goto("/verify-phone/?next=/events/");
  const card = page.getByTestId("add-phone-card");
  await card.getByLabel("Mobile number").fill(digits);
  await card.getByRole("button", { name: "Send code" }).click();

  await expect(card.getByText("This number is linked to another account. Sign in with it instead.")).toBeVisible();
  await expect(card.getByTestId("add-phone-dev-otp")).toHaveCount(0);
  await expect(page).toHaveURL(/\/verify-phone\//);
  expect(await userRow(user.id)).toEqual({ phone: null, isVerified: false });
  const otps = await withQaDb(async (c) => (await c.query(`SELECT count(*)::int AS n FROM "Otp" WHERE phone = $1 AND purpose = 'PHONE_ADD'`, [`+91${digits}`])).rows[0].n);
  expect(otps, "no code sent to someone else's number").toBe(0);
});
