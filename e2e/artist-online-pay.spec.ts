import { test, expect, gotoDashboard } from "./helpers/test";
import { authFile } from "./helpers/personas";
import { useRuleViewport } from "./helpers/viewports";
import { serverFlags } from "./helpers/flags";
import { withQaDb } from "./helpers/qa-db";
import type { Page } from "@playwright/test";

/**
 * R4 / GEN-2612-025 (22 Dec 2026) - artist payments "Pay online" into the
 * payee's connected Razorpay account (buy-in -> organiser's, fee ->
 * artist's), behind FLAG_RAZORPAY_CONNECT (OFF on previews). Who-can-pay,
 * amount source, webhook mapping and the refund table are covered by
 * scripts/artist-online-pay.test.ts (no Razorpay call from CI). This spec:
 *   - flag OFF (the real preview): pay-online + confirm are 404, the artist
 *     status reads { enabled: false }, the real direct-pay list offers no
 *     payOnline (24 Dec: status + list follow the target's real flag, so on
 *     QA with the flag ON they assert the ON contract instead), the artist settings page shows no Connect card, and an
 *     approved buy-in card is unchanged (I've paid, no Pay online);
 *   - the client states with the list / status answered by page.route:
 *     payOnline set -> "Pay buy-in online ₹500" next to the direct option;
 *     paid online -> Confirmed chip + "Paid online · ₹500";
 *     artist status enabled -> Payments heading + Connect card (role artist).
 *
 * T8: writes no data. Every POST here is refused (404) before any read;
 * the lists the pages render are mocked. Persona state is never touched.
 * At 390 and 1440.
 */

// next.config has trailingSlash: true - direct API requests end in "/".
const PERF_ID = "e2e-r4-artist-online-perf";

function item(over: Record<string, unknown> = {}) {
  return {
    id: PERF_ID,
    compensationType: "BUY_IN",
    amount: 500,
    payer: "ARTIST",
    payee: "ORGANISER",
    directPayStatus: "AWAITING_PAYMENT",
    payerReference: null,
    paidMarkedAt: null,
    expiresAt: "2027-01-01T00:00:00.000Z",
    cancelledAt: null,
    confirmedAt: null,
    directRefundStatus: null,
    cancelledBy: null,
    refundReceivedAt: null,
    event: { id: "e2e-r4-event", title: "E2E R4 Open Mic", date: "2027-01-23T00:00:00.000Z", startTime: "19:00" },
    artistName: "E2E R4 Artist",
    orgName: "E2E R4 Org",
    payeeBlock: { name: "E2E R4 Org", upiId: "e2e-r4@upi", upiQrUrl: null },
    ...over,
  };
}

async function mockArtistList(page: Page, asArtist: unknown[]) {
  await page.route("**/api/performances/direct-pay**", (route) => route.fulfill({ json: { asArtist, asOrganiser: [] } }));
}

test.beforeEach(async ({ page, isMobile }) => {
  await useRuleViewport(page, isMobile);
});

test.describe("artist", () => {
  test.use({ storageState: authFile("hrithik") });

  test("[R4] flag OFF: pay-online and its confirm are 404", async ({ request }) => {
    expect((await request.post(`/api/performances/${PERF_ID}/pay-online/`)).status()).toBe(404);
    expect(
      (
        await request.post(`/api/performances/${PERF_ID}/pay-online/confirm/`, {
          data: { razorpay_order_id: "order_x", razorpay_payment_id: "pay_x", razorpay_signature: "0".repeat(64) },
        })
      ).status()
    ).toBe(404);
  });

  // Nightly 24 Dec (run 51484292434): QA has RAZORPAY_CONNECT ON (previews
  // OFF), so the target's real flag decides which contract is asserted
  // (helpers/flags.ts). Each branch is a real assertion, never a skip. The
  // OFF rules also always run in scripts/artist-online-pay-flag-off.test.ts.
  test("[R4] real flag: artist status follows RAZORPAY_CONNECT (OFF: { enabled: false }, start / disconnect 404)", async ({ request }) => {
    const { razorpayConnect } = await serverFlags(request);
    const status = await request.get("/api/razorpay/oauth/status/?as=artist");
    expect(status.status()).toBe(200);
    const body = await status.json();
    if (!razorpayConnect) {
      expect(body).toEqual({ enabled: false });
      expect((await request.get("/api/razorpay/oauth/start/?as=artist", { maxRedirects: 0 })).status()).toBe(404);
      expect((await request.post("/api/razorpay/oauth/disconnect/?as=artist")).status()).toBe(404);
    } else {
      // ON: Hrithik is a signed-in artist, so 200 (not 401 / 403) with his
      // real artist connection state. start / disconnect are never called
      // here: they would change his saved connection (T6).
      expect(body.enabled).toBe(true);
      expect(["NOT_CONNECTED", "CONNECTED", "NEEDS_RECONNECT"]).toContain(body.status);
      expect(typeof body.mode).toBe("string");
      expect(body.accountId === null || typeof body.accountId === "string").toBe(true);
      if (body.status === "NOT_CONNECTED") expect(body.accountId).toBeNull();
    }
  });

  test("[R4] real flag: the real direct-pay list - OFF no Pay online anywhere; ON only on unpaid slots this side pays @needs-db", async ({ request }) => {
    const { razorpayConnect } = await serverFlags(request);
    const res = await request.get("/api/performances/direct-pay/");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.asArtist)).toBe(true);
    expect(Array.isArray(body.asOrganiser)).toBe(true);
    type Row = {
      id: string;
      amount: number;
      payer: string | null;
      directPayStatus: string | null;
      cancelledAt?: string | null;
      paidOnline?: boolean;
      payOnline?: { amountPaise: number; kind: string } | null;
    };
    const sides: Array<["ARTIST" | "ORGANISER", Row[]]> = [
      ["ARTIST", body.asArtist],
      ["ORGANISER", body.asOrganiser],
    ];
    // 24 Dec (run 51506911693): paidOnline is history, not an offer - Hrithik
    // has real online payments on QA (phone tests of 23 Dec), so with the
    // flag OFF a row may still read paidOnline true. OFF contract: payOnline
    // null everywhere; paidOnline true exactly for rows that have a recorded
    // online payment in the QA database (read only, rows untouched).
    let paidInDb = new Set<string>();
    if (!razorpayConnect) {
      const ids = [...body.asArtist, ...body.asOrganiser].map((p: Row) => p.id);
      paidInDb = await withQaDb(async (db) => {
        const { rows } = await db.query<{ id: string }>(
          `SELECT id FROM "Performance" WHERE id = ANY($1) AND "onlinePaidAt" IS NOT NULL AND "onlinePaymentId" IS NOT NULL`,
          [ids]
        );
        return new Set(rows.map((r) => r.id));
      });
    }
    for (const [viewer, list] of sides) {
      for (const p of list) {
        if (!razorpayConnect) {
          expect(p.payOnline ?? null, `${p.id} offers no Pay online with the flag OFF`).toBeNull();
          expect(p.paidOnline ?? false, `${p.id} paidOnline matches its recorded online payment`).toBe(paidInDb.has(p.id));
          continue;
        }
        // ON: paidOnline is a boolean; nothing already paid (online or
        // confirmed) offers Pay online; an offer is this side's own payment.
        expect(typeof p.paidOnline, `${p.id} paidOnline`).toBe("boolean");
        if (p.paidOnline) expect(p.payOnline ?? null, `${p.id} is paid online`).toBeNull();
        if (p.payOnline) {
          expect(p.payer, `${p.id} offer goes to the payer`).toBe(viewer);
          expect(p.directPayStatus, `${p.id} offer only while awaiting payment`).toBe("AWAITING_PAYMENT");
          expect(p.cancelledAt ?? null).toBeNull();
          expect(["BUY_IN", "PAID"]).toContain(p.payOnline.kind);
          expect(Number.isInteger(p.payOnline.amountPaise)).toBe(true);
          expect(p.payOnline.amountPaise).toBeGreaterThanOrEqual(100);
          expect(p.payOnline.amountPaise).toBe(Math.round(p.amount * 100));
        }
      }
    }
  });

  test("[R4] flag OFF: approved buy-in card unchanged - I've paid, no Pay online", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [item({ payOnline: null, paidOnline: false })]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF_ID}"]`);
    await expect(card).toBeVisible();
    await expect(card.locator("[data-afa-direct-pay-chip]")).toHaveAttribute("data-afa-direct-pay-chip", "awaitingPayment");
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.getByText(/Pay (buy-in|artist) online/)).toHaveCount(0);
    await expect(card.locator("[data-afa-paid-online]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r4-artist-card-flag-off-${vp}.png` });
  });

  test("[R4] payOnline set (organiser connected): Pay buy-in online ₹500 next to the direct option", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [item({ payOnline: { amountPaise: 50000, kind: "BUY_IN" }, paidOnline: false })]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF_ID}"]`);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveText("Pay buy-in online ₹500");
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveAttribute("data-afa-pay-online-btn", "BUY_IN");
    // The direct UPI option stays beside it.
    await expect(card.getByRole("button", { name: "I've paid", exact: true })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r4-artist-card-pay-online-${vp}.png` });
    // Not clicked: no order is created.
  });

  test("[R4][S2] Pay buy-in online Checkout gets email + verified phone prefill", async ({ page }) => {
    // Rebased on S2: the artist Checkout passes the same prefill as tickets / venue
    // Pay online. Order and session are mocked; window.Razorpay is a stub that
    // records its options and never opens, so no order or payment exists.
    await page.addInitScript(() => {
      (window as unknown as { Razorpay: unknown }).Razorpay = function (this: unknown, opts: unknown) {
        (window as unknown as { __rzpOpts: unknown }).__rzpOpts = opts;
        return { open: () => {} };
      };
    });
    await page.route("**/api/auth/session**", async (route) => {
      const real = await route.fetch();
      const body = (await real.json().catch(() => ({}))) as { user?: Record<string, unknown> };
      await route.fulfill({ response: real, json: { ...body, user: { ...(body.user ?? {}), email: "e2e-r4-artist@aforaudience.qa", phone: "+919800000002", isVerified: true } } });
    });
    await page.route(`**/api/performances/${PERF_ID}/pay-online**`, (route) =>
      route.fulfill({ json: { keyId: "rzp_test_e2e", orderId: "order_e2e_r4", amount: 50000, currency: "INR" } })
    );
    await mockArtistList(page, [item({ payOnline: { amountPaise: 50000, kind: "BUY_IN" }, paidOnline: false })]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF_ID}"]`);
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveText("Pay buy-in online ₹500");
    await card.locator("[data-afa-pay-online-btn]").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __rzpOpts?: unknown }).__rzpOpts ?? null)).not.toBeNull();
    const opts = await page.evaluate(() => (window as unknown as { __rzpOpts: { prefill?: Record<string, string>; order_id: string } }).__rzpOpts);
    expect(opts.order_id).toBe("order_e2e_r4");
    expect(opts.prefill?.email).toBe("e2e-r4-artist@aforaudience.qa");
    expect(opts.prefill?.contact).toBe("919800000002");
  });

  test("[R4] paid online: Confirmed chip + Paid online line, no manual refund button", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await mockArtistList(page, [
      item({ directPayStatus: "CONFIRMED", confirmedAt: "2026-12-22T10:00:00.000Z", paidOnline: true, onlineRefundStatus: null, payOnline: null }),
    ]);
    await gotoDashboard(page, "/dashboard/artist");
    const card = page.locator(`[data-afa-direct-pay-performance="${PERF_ID}"]`);
    await expect(card.locator("[data-afa-direct-pay-chip]")).toHaveAttribute("data-afa-direct-pay-chip", "confirmed");
    await expect(card.locator("[data-afa-paid-online]")).toHaveText("Paid online · ₹500");
    await expect(card.locator("[data-afa-pay-online-btn]")).toHaveCount(0);
    await expect(card.locator("[data-afa-refund-received-btn]")).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r4-artist-card-paid-online-${vp}.png` });
  });

  // Nightly 24 Dec: follows the real flag too. The card renders only after
  // the status read, so wait for it before asserting either state (a bare
  // toHaveCount(0) passed on QA, flag ON, only when it ran too early).
  test("[R4] real flag: artist settings Connect card follows RAZORPAY_CONNECT (OFF: none)", async ({ page, request, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    const { razorpayConnect } = await serverFlags(request);
    const statusRead = page.waitForResponse((r) => r.url().includes("/api/razorpay/oauth/status") && r.request().method() === "GET");
    await gotoDashboard(page, "/dashboard/artist/edit");
    await expect(page.locator("[data-afa-upi-setting]")).toBeVisible();
    await statusRead;
    if (!razorpayConnect) {
      await expect(page.locator("[data-afa-artist-rzp-connect]")).toHaveCount(0);
      await expect(page.getByTestId("rzp-connect-card")).toHaveCount(0);
    } else {
      // ON: Hrithik's real artist connection state (never changed here).
      await expect(page.locator("[data-afa-artist-rzp-connect]")).toBeVisible();
      const card = page.getByTestId("rzp-connect-card");
      await expect(card).toHaveAttribute("data-role", "artist");
      await expect(card).toHaveAttribute("data-state", /^(not-connected|connected|needs-reconnect)$/);
    }
    await page.screenshot({ path: `test-results/r4-artist-settings-real-${razorpayConnect ? "on" : "off"}-${vp}.png` });
  });

  test("[R4] status enabled (mocked), not connected: Payments heading + artist Connect Razorpay card", async ({ page, isMobile }) => {
    const vp = isMobile ? 390 : 1440;
    await page.route("**/api/razorpay/oauth/status**", (route) =>
      route.fulfill({ json: { enabled: true, status: "NOT_CONNECTED", accountId: null, mode: "test" } })
    );
    await gotoDashboard(page, "/dashboard/artist/edit");
    const section = page.locator("[data-afa-artist-rzp-connect]");
    await expect(section).toBeVisible();
    // Rebased on S1: the card sits under the page's one "Payments" sub-heading
    // (no second heading of its own), above "Public profile".
    await expect(page.getByRole("heading", { name: "Payments", exact: true })).toHaveCount(1);
    const payments = page.locator('[data-afa-settings-section="payments"]');
    const publicProfile = page.locator('[data-afa-settings-section="public-profile"]');
    const top = async (l: typeof section) => (await l.boundingBox())!.y;
    expect(await top(payments), "Connect card under Payments").toBeLessThan(await top(section));
    expect(await top(section), "Connect card above Public profile").toBeLessThan(await top(publicProfile));
    const card = page.getByTestId("rzp-connect-card");
    await expect(card).toHaveAttribute("data-role", "artist");
    await expect(card).toHaveAttribute("data-state", "not-connected");
    await expect(card).toContainText("Organisers can pay your performance fees online");
    await expect(card.getByRole("button", { name: "Connect Razorpay" })).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `test-results/r4-artist-connect-card-${vp}.png` });
  });
});

test.describe("organiser", () => {
  test.use({ storageState: authFile("omkar") });

  test("[R4] flag OFF: organiser pay-online is 404 and the real lineup list offers no Pay artist online", async ({ request }) => {
    expect((await request.post(`/api/performances/${PERF_ID}/pay-online/`)).status()).toBe(404);
    const res = await request.get("/api/performances/direct-pay/");
    expect(res.status()).toBe(200);
    const body = await res.json();
    for (const p of body.asOrganiser ?? []) {
      expect(p.payOnline ?? null).toBeNull();
      expect(p.paidOnline ?? false).toBe(false);
    }
  });
});
