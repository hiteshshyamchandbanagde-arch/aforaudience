import { expect, type APIRequestContext } from "@playwright/test";

/**
 * Night 23 Dec 2026 (nightly fix) - read the TARGET's server feature flags so a
 * flag spec asserts the state the target is really in (previews: flags OFF;
 * QA since 22 Dec: FAQ, INSTALL_PROMPT, AUDIENCE_UPI, RAZORPAY_CONNECT,
 * CANCEL_EVENT ON). Each spec asserts the OFF behaviour when OFF and the ON
 * behaviour when ON - never a skip.
 *
 *   faq / installPrompt / audienceUpi - from /api/flags.
 *   razorpayConnect - /api/flags doesn't list it; /api/razorpay/oauth/status
 *     answers exactly { enabled: false } (200) only when the flag is OFF
 *     (ON: 401 signed out, 403 for a non-organiser, { enabled: true, ... }).
 */
export type ServerFlags = {
  faq: boolean;
  installPrompt: boolean;
  audienceUpi: boolean;
  razorpayConnect: boolean;
};

export async function serverFlags(request: APIRequestContext): Promise<ServerFlags> {
  // next.config has trailingSlash: true - API paths end in "/".
  const res = await request.get("/api/flags/");
  expect(res.status(), "/api/flags status").toBe(200);
  const body = await res.json();
  for (const k of ["faq", "installPrompt", "audienceUpi"]) {
    expect(typeof body[k], `/api/flags ${k} is a boolean`).toBe("boolean");
  }
  const status = await request.get("/api/razorpay/oauth/status/", { maxRedirects: 0 });
  let razorpayConnect = true;
  if (status.status() === 200) {
    const s = await status.json();
    razorpayConnect = s.enabled !== false;
  }
  return { faq: body.faq, installPrompt: body.installPrompt, audienceUpi: body.audienceUpi, razorpayConnect };
}
