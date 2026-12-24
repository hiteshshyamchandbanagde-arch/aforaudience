import { test, expect } from "./helpers/test";
import type { APIRequestContext } from "@playwright/test";
import { withQaDb } from "./helpers/qa-db";

// P0 (24 Dec 2026) - public pages sent private fields to visitors.
//
// A visitor without login fetched the public event page and its page
// source carried each lineup artist's email, phone, password hash,
// tokenVersion, lock / suspend fields, and the organiser's wallet, UPI,
// Razorpay account, PAN and GSTIN. This spec owns its data (T8): it creates
// an organiser, an artist and a venue owner whose private columns hold
// spec-only marker values, an approved event with that artist on the
// lineup at that venue, and a live tour; then, logged out, it fetches the
// HTML source and the public JSON addresses and checks that no private
// field is there. A failure names the FIELD and the ADDRESS, never a value.
// Everything it created is deleted afterwards.

test.use({ storageState: { cookies: [], origins: [] } });

const r = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const id = (k: string) => `e2epf1224${k}${r}`;
const IDS = {
  orgUser: id("ou"), artUser: id("au"), ownUser: id("vu"),
  organiser: id("og"), artist: id("ar"), owner: id("vo"),
  venue: id("ve"), tour: id("to"), event: id("ev"), perf: id("pe"),
};
const TOUR_SLUG = `e2e-pf1224-${r}`;
const mark = (field: string) => `PFX${r}${field}`;
const phoneDigits = () => String(Math.floor(1e7 + Math.random() * 9e7));

// Private values the fixture rows hold. Field name -> marker value.
const MARKERS: Record<string, string> = {
  email: `${mark("email")}@example.invalid`.toLowerCase(),
  phone: `+9199${phoneDigits()}`,
  password: mark("passwordhash"),
  suspendReason: mark("suspendReason"),
  lockedUntil: "2001-02-03T04:05:06.789Z",
  organiserUpiId: `${mark("orgupi")}@upi`.toLowerCase(),
  organiserUpiQrUrl: `https://example.invalid/${mark("orgqr")}.png`,
  panNumber: mark("PAN"),
  gstin: mark("GSTIN"),
  razorpayAccountId: `acc_${mark("rzp")}`,
  artistUpiId: `${mark("artupi")}@upi`.toLowerCase(),
  artistUpiQrUrl: `https://example.invalid/${mark("artqr")}.png`,
  ownerUpiId: `${mark("ownupi")}@upi`.toLowerCase(),
  payerReference: mark("payerReference"),
  onlineOrderId: `order_${mark("ord")}`,
  onlinePaymentId: `pay_${mark("pay")}`,
};
// Numeric private values: the key followed by this exact value.
const NUMERIC: Record<string, string> = { walletBalance: "4321.9876", tokenVersion: "7319", feeAmount: "8765.4321" };

// Keys that must never be a data key in a public response.
const FORBIDDEN_KEYS = [
  "password", "email", "phone", "tokenVersion", "failedLoginAttempts", "lockedUntil", "isSuspended", "suspendReason",
  "suspendedAt", "suspendedByUserId", "upiId", "upiQrUrl", "panNumber", "gstin", "razorpayAccountId",
  "razorpayAccountStatus", "walletBalance", "feeAmount", "buyInAmount", "payerReference", "onlineOrderId",
  "onlinePaymentId", "onlineAccountId", "onlineRefundId",
];
// In HTML the dictionary carries UI words like "email" / "phone" / "password"
// as translation keys, so the page source is checked for these data-only
// keys plus every marker value (which no dictionary can contain).
const HTML_DATA_ONLY_KEYS = FORBIDDEN_KEYS.filter((k) => !["password", "email", "phone", "upiId", "isSuspended"].includes(k));

function forbiddenKeyPaths(value: unknown, path = "$", out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => forbiddenKeyPaths(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.includes(k) && v !== undefined) out.push(`${path}.${k}`);
      forbiddenKeyPaths(v, `${path}.${k}`, out);
    }
  }
  return out;
}

function markerHits(text: string): string[] {
  const lower = text.toLowerCase();
  const hits = Object.entries(MARKERS).filter(([, v]) => lower.includes(v.toLowerCase())).map(([f]) => f);
  for (const [f, v] of Object.entries(NUMERIC)) {
    if (new RegExp(`${f}\\\\*"\\s*:\\s*${v.replace(".", "\\.")}`).test(text)) hits.push(f);
  }
  return hits;
}

function htmlKeyHits(html: string): string[] {
  return HTML_DATA_ONLY_KEYS.filter((k) => new RegExp(`\\\\?"${k}\\\\?"\\s*:`).test(html));
}

async function seed() {
  await withQaDb(async (db) => {
    const users: [string, string, string][] = [
      [IDS.orgUser, "ORGANISER", "Org"],
      [IDS.artUser, "ARTIST", "Artist"],
      [IDS.ownUser, "VENUE_OWNER", "Owner"],
    ];
    for (const [uid, role, label] of users) {
      // Only the artist's user carries the person markers (email, phone, hash,
      // suspend/lock): that is the row the event page leaked. The others get
      // plain unique placeholders.
      const isArtist = uid === IDS.artUser;
      await db.query(
        `INSERT INTO "User" (id, name, "displayName", email, phone, password, role, "isVerified", "isApproved", "onboardedAt",
                             "suspendReason", "lockedUntil", "tokenVersion", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, true, now(), $8, $9, $10, now())`,
        [
          uid, `e2e_pf_${label.toLowerCase()}_${r}`, `E2E PF ${label}`,
          isArtist ? MARKERS.email : `${uid}@example.invalid`,
          isArtist ? MARKERS.phone : null,
          isArtist ? MARKERS.password : "x-not-a-login",
          role,
          isArtist ? MARKERS.suspendReason : null,
          isArtist ? MARKERS.lockedUntil : null,
          isArtist ? Number(NUMERIC.tokenVersion) : 0,
        ],
      );
    }
    await db.query(
      `INSERT INTO "Organiser" (id, "userId", "orgName", "isApproved", "walletBalance", "upiId", "upiQrUrl", "razorpayAccountId", "panNumber", "gstin")
       VALUES ($1, $2, $3, true, $4, $5, $6, $7, $8, $9)`,
      [IDS.organiser, IDS.orgUser, `E2E PF Org ${r}`, Number(NUMERIC.walletBalance), MARKERS.organiserUpiId, MARKERS.organiserUpiQrUrl,
        MARKERS.razorpayAccountId, MARKERS.panNumber, MARKERS.gstin],
    );
    await db.query(`INSERT INTO "Artist" (id, "userId", bio, genre, "upiId", "upiQrUrl") VALUES ($1, $2, 'E2E PF artist', '{Comedy}', $3, $4)`,
      [IDS.artist, IDS.artUser, MARKERS.artistUpiId, MARKERS.artistUpiQrUrl]);
    await db.query(`INSERT INTO "VenueOwner" (id, "userId", "isApproved", "upiId") VALUES ($1, $2, true, $3)`, [IDS.owner, IDS.ownUser, MARKERS.ownerUpiId]);
    await db.query(
      `INSERT INTO "Venue" (id, "ownerId", name, address, city, capacity, "isApproved") VALUES ($1, $2, $3, 'E2E PF Road 1', 'Pune', 80, true)`,
      [IDS.venue, IDS.owner, `E2E PF Venue ${r}`],
    );
    await db.query(`INSERT INTO "Tour" (id, "organiserId", title, slug, status, "updatedAt") VALUES ($1, $2, $3, $4, 'LIVE', now())`,
      [IDS.tour, IDS.organiser, `E2E PF Tour ${r}`, TOUR_SLUG]);
    await db.query(
      `INSERT INTO "Event" (id, "organiserId", "venueId", "tourId", title, description, type, status, date, "startTime", "endTime", "isFree",
                            "totalSeats", "availableSeats", "maxSeatsPerBooking", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'An event the public-private-fields spec creates and deletes.', 'OPEN_MIC', 'APPROVED',
               date_trunc('day', now()) + interval '60 days', '19:00', '21:00', true, 50, 50, 4, now())`,
      [IDS.event, IDS.organiser, IDS.venue, IDS.tour, `E2E PF Event ${r}`],
    );
    await db.query(
      `INSERT INTO "Performance" (id, "eventId", "artistId", slot, duration, "compensationType", "feeAmount", "payerReference", "onlineOrderId", "onlinePaymentId")
       VALUES ($1, $2, $3, 1, 10, 'PAID', $4, $5, $6, $7)`,
      [IDS.perf, IDS.event, IDS.artist, Number(NUMERIC.feeAmount), MARKERS.payerReference, MARKERS.onlineOrderId, MARKERS.onlinePaymentId],
    );
  });
}

async function cleanup() {
  await withQaDb(async (db) => {
    await db.query(`DELETE FROM "Follow" WHERE "targetId" = ANY($1)`, [[IDS.artist, IDS.organiser, IDS.venue]]).catch(() => undefined);
    await db.query(`DELETE FROM "Performance" WHERE "eventId" = $1`, [IDS.event]);
    await db.query(`DELETE FROM "Event" WHERE id = $1`, [IDS.event]);
    await db.query(`DELETE FROM "Tour" WHERE id = $1`, [IDS.tour]);
    await db.query(`DELETE FROM "Venue" WHERE id = $1`, [IDS.venue]);
    await db.query(`DELETE FROM "VenueOwner" WHERE id = $1`, [IDS.owner]);
    await db.query(`DELETE FROM "Artist" WHERE id = $1`, [IDS.artist]);
    await db.query(`DELETE FROM "Organiser" WHERE id = $1`, [IDS.organiser]);
    await db.query(`DELETE FROM "User" WHERE id = ANY($1)`, [[IDS.orgUser, IDS.artUser, IDS.ownUser]]);
  });
}

async function fetchText(request: APIRequestContext, address: string): Promise<{ status: number; text: string }> {
  const res = await request.get(address);
  return { status: res.status(), text: await res.text() };
}

test.describe.configure({ mode: "serial" });

test.describe("[P0-1224] public pages and addresses carry no private field @needs-db", () => {
  test.beforeAll(async () => {
    await seed();
  });
  test.afterAll(async () => {
    await cleanup();
  });

  const pages = () => [
    `/events/${IDS.event}`,
    `/artists/${IDS.artist}`,
    `/venues/${IDS.venue}`,
    `/tours/${TOUR_SLUG}`,
    `/events`,
    `/artists`,
    `/venues`,
    `/`,
  ];
  const apis = () => [
    `/api/events/${IDS.event}`,
    `/api/artists/${IDS.artist}`,
    `/api/venues/${IDS.venue}`,
    `/api/tours/${TOUR_SLUG}`,
    `/api/events/${IDS.event}/seats`,
    `/api/events`,
    `/api/events?city=Pune`,
    `/api/artists`,
    `/api/venues`,
  ];

  test("HTML source of the public pages holds no private value or data-only private key", async ({ request }) => {
    const problems: string[] = [];
    for (const address of pages()) {
      const { status, text } = await fetchText(request, address);
      expect(status, `${address} status`).toBeLessThan(400);
      for (const f of markerHits(text)) problems.push(`${address}: value of ${f}`);
      for (const k of htmlKeyHits(text)) problems.push(`${address}: key ${k}`);
    }
    // The fixture really is on the pages it should be on (so a pass means something).
    const event = await fetchText(request, `/events/${IDS.event}`);
    expect(event.text, "event page shows the fixture artist").toContain("E2E PF Artist");
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("public JSON addresses hold no private key or value", async ({ request }) => {
    const problems: string[] = [];
    for (const address of apis()) {
      const { status, text } = await fetchText(request, address);
      expect(status, `${address} status`).toBeLessThan(400);
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        problems.push(`${address}: not JSON`);
        continue;
      }
      for (const p of forbiddenKeyPaths(json)) problems.push(`${address}: key ${p}`);
      for (const f of markerHits(text)) problems.push(`${address}: value of ${f}`);
    }
    const ev = await fetchText(request, `/api/events/${IDS.event}`);
    expect(ev.text, "event API returns the fixture lineup").toContain(IDS.artist);
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
