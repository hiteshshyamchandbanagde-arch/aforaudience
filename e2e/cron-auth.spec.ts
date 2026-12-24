import { test, expect } from "./helpers/test";

/**
 * Batch 1 item 3 (24 Dec 2026) - /api/cron/post-show-rating-prompts let
 * everyone in while CRON_SECRET was unset (QA and production today). Now a
 * call without the secret, or with a wrong one, is refused with 401 on any
 * deployed site: missing secret -> 401, set secret -> only the exact
 * "Bearer <CRON_SECRET>" gets in. The rule itself: scripts/cron-auth.test.ts.
 *
 * Reads and writes no data: a refused call never reaches the job. Do not
 * point this spec at a deployment from before this fix (there, with no
 * secret set, the call would run the job). Local `next dev` without a secret
 * is allowed by design: run it against a deployed URL (or a server with CRON_SECRET set).
 */
const CRON = "/api/cron/post-show-rating-prompts";

test.describe("Batch 1 item 3: cron link needs the secret", () => {
  test("[B1-CRON-401] no Authorization header -> 401", async ({ request }) => {
    const res = await request.get(CRON, { headers: {} });
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("[B1-CRON-401] wrong or empty Bearer -> 401", async ({ request }) => {
    for (const authorization of ["Bearer wrong-secret", "Bearer ", "Bearer undefined"]) {
      const res = await request.get(CRON, { headers: { authorization } });
      expect(res.status(), authorization).toBe(401);
    }
  });
});
