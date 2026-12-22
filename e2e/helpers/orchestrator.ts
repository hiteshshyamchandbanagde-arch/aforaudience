import fs from "fs";
import path from "path";
import { request } from "@playwright/test";
import type { ClientBase } from "pg";
import { hasQaDatabase, warn, withQaDb } from "./qa-db";
import { keepFixturesUpcoming } from "./upcoming-fixtures";
import { ensurePayAtEntrySeatsFixture } from "./pay-at-entry-fixture";
import { keepPersonaCities, keepPersonaLocales } from "./persona-cities";
import { PERSONAS } from "./personas";
import { launchWavesPreflightMessage } from "./launch-waves-preflight";
import { paidBookingsPreflightMessage } from "./paid-bookings-preflight";
import {
  healWarning,
  runChecks,
  selectedSpecs,
  summaryLine,
  type Check,
  type CheckOutcome,
  type CheckResult,
  type OffendingRow,
} from "./orchestrator-core";

/**
 * e2e orchestrator (20 Dec 2026): the registry of checks global-setup.ts
 * runs before any spec. The decision logic (heal vs block, the one block
 * message, row cap, spec selection) is in orchestrator-core.ts and
 * self-tested by scripts/e2e-orchestrator.test.ts.
 *
 * BLOCK_CHECKS run before the shared logins, so a conflict stops the run
 * in about a minute. They only READ: shared QA data is Hitesh's (he may be
 * mid manual QA), never changed here. Each one is listed in
 * docs/e2e-data-dependence.md with the spec line that relies on it.
 *
 * HEAL_CHECKS run after the logins (QA database only), as global setup
 * did before the orchestrator: they repair only data e2e owns.
 *
 * Every run writes test-results/orchestrator.json and one summary line.
 */
export type OrchestratorCtx = { baseURL: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT = path.join(__dirname, "..", "..", "test-results", "orchestrator.json");
const NO_DB = "E2E_DATABASE_URL is not set";

/** GET a JSON body from the site under test; throws with a clear line on failure. */
async function getJson(baseURL: string, url: string, what: string): Promise<unknown> {
  const ctx = await request.newContext({ baseURL });
  try {
    const res = await ctx.get(url);
    if (!res.ok()) throw new Error(`HTTP ${res.status()} ${res.statusText()}`);
    return await res.json();
  } catch (err) {
    throw new Error(`QA pre-flight: could not read ${what} from ${baseURL}${url} (${(err as Error).message}). No tests were run.`);
  } finally {
    await ctx.dispose();
  }
}

type ApiEvent = { id: string; title: string; date: string };

async function publicEvents(baseURL: string): Promise<ApiEvent[]> {
  const body = await getJson(baseURL, "/api/events/", "the public event list");
  return Array.isArray(body) ? (body as ApiEvent[]) : [];
}

/** A DB-backed block check: rows the query returns break the condition. */
function dbOutcome(rows: OffendingRow[] | null): CheckOutcome {
  if (rows === null) return { skipped: NO_DB };
  return { rows };
}

async function dbCount(sql: string, params: unknown[]): Promise<number | null> {
  if (!hasQaDatabase()) return null;
  const { rows } = await withQaDb((db: ClientBase) => db.query(sql, params));
  return Number(rows[0]?.n ?? 0);
}

/** One row naming a missing thing, so the block message says what is absent. */
const missing = (id: string, name: string, owner?: string): OffendingRow[] => [{ id, name: `missing: ${name}`, owner }];

const OMKAR = PERSONAS.omkar.identifier;
const ATUL = PERSONAS.atul.identifier;
const VINAYAK = PERSONAS.vinayak.identifier;

export const BLOCK_CHECKS: Check<OrchestratorCtx>[] = [
  {
    id: "launch-waves-open",
    kind: "block",
    specs: ["*"],
    expects: "launch waves W1-W3 open on QA",
    run: async ({ baseURL }) => ({
      message: launchWavesPreflightMessage(await getJson(baseURL, "/api/platform-settings/launch-waves/", "the launch waves")),
    }),
  },
  {
    id: "paid-bookings-off",
    kind: "block",
    specs: ["*"],
    expects: "Paid bookings OFF on QA (QA mirrors prod)",
    run: async ({ baseURL }) => ({
      message: paidBookingsPreflightMessage(await getJson(baseURL, "/api/platform-settings/paid-bookings/", "the Paid bookings switch")),
    }),
  },
  {
    // BUG-2612-018 B (T8) - the partner phone step is the SMS-OTP-ON flow
    // (code to the number, dev OTP on QA). With SMS OTP off the profile
    // shows the "temporarily unavailable" blocker and the code steps cannot
    // run (the SMS-off test mocks the flag itself).
    id: "sms-otp-on",
    kind: "block",
    specs: ["e2e/partner-phone-required.spec.ts"],
    expects: "SMS OTP ON on QA (PlatformSettings.smsOtpEnabled)",
    fix: "Turn SMS OTP back on in Admin -> Platform settings on QA.",
    run: async ({ baseURL }) => {
      const body = (await getJson(baseURL, "/api/auth/sms-otp/", "the SMS OTP switch")) as { enabled?: boolean };
      return { rows: body?.enabled === true ? [] : missing("sms-otp", "SMS OTP switched on") };
    },
  },
  {
    id: "venue-cities",
    kind: "block",
    specs: ["e2e/zero-events-copy.spec.ts", "e2e/artist-events-load.spec.ts", "e2e/events-city-empty.spec.ts", "e2e/events-count-copy.spec.ts", "e2e/venue-rates.spec.ts"],
    expects: "an approved venue in Mumbai (zero-events-copy's city dropdown option) and at least one venue city",
    fix: "Re-approve or restore the Mumbai venue (Bandra Basement Stage) on QA, or change the spec so it serves its own city list.",
    run: async ({ baseURL }) => {
      const body = (await getJson(baseURL, "/api/venues/cities/", "the venue city list")) as { cities?: { city: string }[] };
      const cities = (body?.cities ?? []).map((c) => c.city);
      return { rows: cities.includes("Mumbai") ? [] : missing("Mumbai", "approved venue city Mumbai") };
    },
  },
  {
    id: "upcoming-events",
    kind: "block",
    specs: ["e2e/discover-carousels.mobile.spec.ts", "e2e/events-count-copy.spec.ts", "e2e/plurals.spec.ts"],
    expects: "at least 2 public events more than a day ahead",
    fix: "Publish or move forward 2 events on QA, or change these specs to serve their own events.",
    run: async ({ baseURL }) => {
      const n = (await publicEvents(baseURL)).filter((e) => new Date(e.date).getTime() > Date.now() + DAY_MS).length;
      return { rows: n >= 2 ? [] : missing("upcoming", `${2 - n} more upcoming event(s) (found ${n})`) };
    },
  },
  {
    id: "past-events",
    kind: "block",
    specs: ["e2e/artist-browse-events.spec.ts"],
    expects: "at least one past public event (e.g. Tuesday Night Open Mic) for Browse Events to leave out",
    fix: "Keep a past APPROVED/COMPLETED event on QA, or change the spec to serve its own past event.",
    run: async ({ baseURL }) => {
      const n = (await publicEvents(baseURL)).filter((e) => new Date(e.date).getTime() <= Date.now()).length;
      return { rows: n > 0 ? [] : missing("past", "a past public event") };
    },
  },
  {
    id: "omkar-events-and-tour",
    kind: "block",
    specs: ["e2e/dashboard-i18n-organiser.spec.ts", "e2e/organiser-sales-split.spec.ts"],
    expects: "Omkar (organiser persona) has at least one event and one Tour",
    fix: "Re-seed Omkar's events/tour (npm run db:seed:qa), or change the specs to serve their own.",
    run: async () => {
      const ev = await dbCount(`SELECT count(*) AS n FROM "Event" e JOIN "Organiser" o ON o.id = e."organiserId" JOIN "User" u ON u.id = o."userId" WHERE u.email = $1`, [OMKAR]);
      const tours = await dbCount(`SELECT count(*) AS n FROM "Tour" t JOIN "Organiser" o ON o.id = t."organiserId" JOIN "User" u ON u.id = o."userId" WHERE u.email = $1`, [OMKAR]);
      if (ev === null || tours === null) return dbOutcome(null);
      return dbOutcome([...(ev > 0 ? [] : missing("omkar-events", "an event", OMKAR)), ...(tours > 0 ? [] : missing("omkar-tour", "a Tour", OMKAR))]);
    },
  },
  {
    id: "atul-jaipur-tickets",
    kind: "block",
    specs: ["e2e/unfinished-checkout.spec.ts"],
    expects: "Atul holds at least one CONFIRMED booking for Jaipur Mic Gala 100 (qa-jaipur-event-0001)",
    fix: "Re-seed Atul's Jaipur tickets (npm run db:seed:qa), or change the spec to serve its own bookings.",
    run: async () => {
      const n = await dbCount(
        `SELECT count(*) AS n FROM "Booking" b JOIN "User" u ON u.id = b."userId" WHERE u.email = $1 AND b."eventId" = 'qa-jaipur-event-0001' AND b.status = 'CONFIRMED'`,
        [ATUL]
      );
      if (n === null) return dbOutcome(null);
      return dbOutcome(n > 0 ? [] : missing("qa-jaipur-event-0001", "a CONFIRMED Jaipur Mic Gala 100 booking", ATUL));
    },
  },
  {
    id: "vinayak-venues",
    kind: "block",
    specs: ["e2e/venue-sales-empty.spec.ts"],
    expects: "Vinayak (venue persona) owns at least one venue",
    fix: "Re-seed Vinayak's venues (npm run db:seed:qa), or change the spec to serve its own venues.",
    run: async () => {
      const n = await dbCount(
        `SELECT count(*) AS n FROM "Venue" v JOIN "VenueOwner" vo ON vo.id = v."ownerId" JOIN "User" u ON u.id = vo."userId" WHERE u.email = $1`,
        [VINAYAK]
      );
      if (n === null) return dbOutcome(null);
      return dbOutcome(n > 0 ? [] : missing("vinayak-venues", "a venue", VINAYAK));
    },
  },
];

const dbHeal = (id: string, expects: string, fn: () => Promise<string[]>): Check<OrchestratorCtx> => ({
  id,
  kind: "heal",
  specs: ["*"],
  expects,
  run: async () => (hasQaDatabase() ? { fixed: await fn() } : { skipped: NO_DB }),
});

export const HEAL_CHECKS: Check<OrchestratorCtx>[] = [
  // Before keepFixturesUpcoming, so a first-time create is dated by it too.
  dbHeal("pay-at-entry-fixture", "the Pay at Entry seats fixture exists", async () => {
    await withQaDb(ensurePayAtEntrySeatsFixture);
    return [];
  }),
  dbHeal("upcoming-fixtures", "the seeded fixtures the specs need are upcoming", async () =>
    (await withQaDb(keepFixturesUpcoming)).map((m) => `upcoming fixture "${m.title}" moved from ${m.from.toISOString()} to ${m.to.toISOString()}`)
  ),
  dbHeal("persona-cities", "personas' saved cities as seeded", async () =>
    (await withQaDb(keepPersonaCities)).map((c) => `${c.label}'s saved city was ${c.from ?? "unset"} (changed outside the suite); put back to ${c.to}.`)
  ),
  dbHeal("persona-locales", "personas' account language unset", async () => {
    const emails = Object.values(PERSONAS).map((p) => p.identifier);
    return (await withQaDb((db) => keepPersonaLocales(db, emails))).map((l) => `${l.email}'s account language was ${l.from}; put back to none.`);
  }),
];

const allResults: CheckResult[] = [];

function writeReport() {
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify({ generatedAt: new Date().toISOString(), summary: summaryLine(allResults), checks: allResults }, null, 2));
}

/** Phase 1, before the logins: the block checks. Throws one message if any blocks. */
export async function orchestratePreflight(ctx: OrchestratorCtx): Promise<void> {
  const { results, blocked } = await runChecks(BLOCK_CHECKS, ctx, { selected: selectedSpecs(process.argv) });
  allResults.push(...results);
  for (const r of results) if (r.status === "pass") console.log(`[e2e orchestrator] ${r.id}: ok`);
  if (blocked) {
    console.log(summaryLine(allResults));
    writeReport();
    throw new Error(blocked);
  }
}

/** Phase 2, after the logins: the heal checks (QA database only). */
export async function orchestrateHeal(ctx: OrchestratorCtx): Promise<void> {
  const { results } = await runChecks(HEAL_CHECKS, ctx);
  allResults.push(...results);
  for (const r of results) if (r.status === "healed") warn("e2e setup", healWarning(r));
  console.log(summaryLine(allResults));
  writeReport();
}
