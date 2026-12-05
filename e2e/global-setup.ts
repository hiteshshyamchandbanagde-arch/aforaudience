import fs from "fs";
import { request, type FullConfig } from "@playwright/test";
import { AUTH_DIR, PERSONAS, authFile, type PersonaKey } from "./helpers/personas";
import { hasQaDatabase, warn, withQaDb } from "./helpers/qa-db";
import { keepFixturesUpcoming } from "./helpers/upcoming-fixtures";
import { ensurePayAtEntrySeatsFixture } from "./helpers/pay-at-entry-fixture";
import { keepPersonaCities, keepPersonaLocales } from "./helpers/persona-cities";
import { ADMIN_AUTH_FILE, createTempAdmin, deleteTempAdmin } from "./helpers/temp-admin";
import { launchWavesPreflightMessage } from "./helpers/launch-waves-preflight";
import { paidBookingsPreflightMessage } from "./helpers/paid-bookings-preflight";

/**
 * Runs once before the suite.
 *
 * 1. Warm-up: one request to the base URL with a 60 s budget. The first
 *    request of a run can hit a cold Vercel function and a sleeping
 *    Supabase pool; paying for that here keeps it out of the first test.
 *    If the site is down, the whole run fails in about a minute with one
 *    clear message instead of timing out test by test.
 * 2. Shared logins: each persona signs in once (the same credentials
 *    endpoint the login form posts to) and its session is saved to
 *    e2e/.auth/<persona>.json for specs to reuse. The login form itself
 *    is covered by login-code-case.spec.ts.
 * 3. Temp admin (QA database only): a throwaway ADMIN for this run, signed
 *    in once and saved to e2e/.auth/temp-admin.json; its password is
 *    random and lives only in memory (helpers/temp-admin.ts).
 *    global-teardown.ts deletes it.
 * 4. Upcoming fixtures (QA database only, BUG-2610-013): the seeded events
 *    the specs need upcoming are moved forward if the clock has caught up
 *    with them (helpers/upcoming-fixtures.ts). seed-health.spec.ts runs
 *    before every other spec and fails in one line if they still aren't.
 * 5. Persona cities (QA database only): a persona's saved city changed
 *    by hand on QA is put back (helpers/persona-cities.ts), with a
 *    warning; seed-health.spec.ts checks it too. Their account language
 *    (GEN-2610-006) is put back to none the same way.
 *
 * Between 1 and 2, the launch-wave pre-flight (HANDOFF Part 71): all four
 * waves must be open on QA, or the run stops with one message naming the
 * closed wave (helpers/launch-waves-preflight.ts). Then Paid bookings must
 * be OFF on QA (helpers/paid-bookings-preflight.ts). Both read-only.
 */
const WARM_UP_BUDGET_MS = 60_000;

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use?.baseURL;
  if (!baseURL) throw new Error("[e2e setup] No baseURL configured.");

  const warmUp = await request.newContext({ baseURL });
  try {
    const started = Date.now();
    const res = await warmUp.get("/", { timeout: WARM_UP_BUDGET_MS });
    if (!res.ok()) {
      throw new Error(`HTTP ${res.status()} ${res.statusText()}`);
    }
    console.log(`[e2e setup] ${baseURL} answered in ${Date.now() - started} ms`);
  } catch (err) {
    throw new Error(
      `[e2e setup] The site under test is not reachable: ${baseURL} (${(err as Error).message}). ` +
        `No tests were run.`
    );
  } finally {
    await warmUp.dispose();
  }

  await checkLaunchWaves(baseURL);
  await checkPaidBookingsOff(baseURL);

  if (!hasQaDatabase()) {
    warn(
      "e2e setup",
      "E2E_DATABASE_URL is not set: specs tagged @needs-db (waitlist-wallet-credit, design-system-goal) are NOT run, and accounts registered by registration.spec.ts are not deleted."
    );
  }

  fs.mkdirSync(AUTH_DIR, { recursive: true });
  for (const key of Object.keys(PERSONAS) as PersonaKey[]) {
    await signIn(baseURL, PERSONAS[key], authFile(key));
  }

  if (hasQaDatabase()) {
    // Before keepFixturesUpcoming, so a first-time create is dated by it too.
    await withQaDb(ensurePayAtEntrySeatsFixture);
    const moved = await withQaDb(keepFixturesUpcoming);
    for (const m of moved) {
      console.log(`[e2e setup] upcoming fixture "${m.title}" moved from ${m.from.toISOString()} to ${m.to.toISOString()}`);
    }
    const cities = await withQaDb(keepPersonaCities);
    for (const c of cities) {
      warn("e2e setup", `${c.label}'s saved city was ${c.from ?? "unset"} (changed outside the suite); put back to ${c.to}.`);
    }
    const emails = Object.values(PERSONAS).map((p) => p.identifier);
    for (const l of await withQaDb((db) => keepPersonaLocales(db, emails))) {
      warn("e2e setup", `${l.email}'s account language was ${l.from}; put back to none.`);
    }

    const { run, password } = await createTempAdmin();
    try {
      await signIn(baseURL, { label: "E2E temp admin", identifier: run.email, password }, ADMIN_AUTH_FILE);
    } catch (err) {
      // A failed setup may not reach global teardown: remove it here.
      await deleteTempAdmin(run);
      throw err;
    }
  }
}

/**
 * Reads the launch-wave hint the app itself serves (backed by the QA
 * PlatformSettings singleton) and throws one clear message if any wave is
 * off. 11 Nov: W1 left OFF turned into ~50 unrelated failures per shard.
 */
async function checkLaunchWaves(baseURL: string) {
  const ctx = await request.newContext({ baseURL });
  let body: unknown;
  try {
    const res = await ctx.get("/api/platform-settings/launch-waves/");
    if (!res.ok()) throw new Error(`HTTP ${res.status()} ${res.statusText()}`);
    body = await res.json();
  } catch (err) {
    throw new Error(
      `QA pre-flight: could not read the launch waves from ${baseURL}/api/platform-settings/launch-waves/ (${(err as Error).message}). No tests were run.`
    );
  } finally {
    await ctx.dispose();
  }
  const message = launchWavesPreflightMessage(body);
  if (message) throw new Error(message);
  console.log("[e2e setup] launch waves W1-W3 open");
}

/**
 * Same idea for the Paid bookings switch: QA mirrors prod with it OFF
 * (decision 1 Dec 2026) and the specs run on pay-at-entry and free events.
 * Throws one clear message if it is ON (helpers/paid-bookings-preflight.ts).
 */
async function checkPaidBookingsOff(baseURL: string) {
  const ctx = await request.newContext({ baseURL });
  let body: unknown;
  try {
    const res = await ctx.get("/api/platform-settings/paid-bookings/");
    if (!res.ok()) throw new Error(`HTTP ${res.status()} ${res.statusText()}`);
    body = await res.json();
  } catch (err) {
    throw new Error(
      `QA pre-flight: could not read the Paid bookings switch from ${baseURL}/api/platform-settings/paid-bookings/ (${(err as Error).message}). No tests were run.`
    );
  } finally {
    await ctx.dispose();
  }
  const message = paidBookingsPreflightMessage(body);
  if (message) throw new Error(message);
  console.log("[e2e setup] Paid bookings OFF (QA mirrors prod)");
}

async function signIn(
  baseURL: string,
  persona: { label: string; identifier: string; password: string },
  stateFile: string
) {
  const ctx = await request.newContext({ baseURL });
  try {
    // next.config has trailingSlash: true - ask for the slashed paths so a
    // POST is never turned into a redirect.
    const csrfRes = await ctx.get("/api/auth/csrf/");
    const { csrfToken } = (await csrfRes.json()) as { csrfToken?: string };
    if (!csrfToken) throw new Error(`no CSRF token (HTTP ${csrfRes.status()})`);

    await ctx.post("/api/auth/callback/credentials/", {
      form: {
        csrfToken,
        identifier: persona.identifier,
        password: persona.password,
        callbackUrl: baseURL,
        json: "true",
      },
    });

    const sessionRes = await ctx.get("/api/auth/session/");
    const session = (await sessionRes.json()) as { user?: { email?: string } };
    if (!session?.user) {
      throw new Error("the credentials were not accepted (no session after sign-in)");
    }

    await ctx.storageState({ path: stateFile });
    console.log(`[e2e setup] signed in ${persona.label}`);
  } catch (err) {
    throw new Error(
      `[e2e setup] Could not sign in ${persona.label} <${persona.identifier}> at ${baseURL}: ` +
        `${(err as Error).message}. No tests were run.`
    );
  } finally {
    await ctx.dispose();
  }
}
