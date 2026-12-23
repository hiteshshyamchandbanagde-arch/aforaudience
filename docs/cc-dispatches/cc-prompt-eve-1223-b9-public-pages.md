# CC dispatch: 23 Dec evening, B9 - public pages: cancelled artists, venue-lost events, All Cities

> Create branch **`fix/public-pages-1223`** off current `origin/qa`. **60-min limit.** Small commits, push after each, last one without `[wip]`. No migration, no workflow edits, no QA data changes, no CI e2e. Locales last (all 12, one file per edit).

From the 21:20 phone test on QA (Radhe Open Mic `cmxvk038c000002nw5uarmzmu`, Mausami ki Masti `cmxywa0pe000002qzmlaamcbe`).

1. **Must fix before launch: artists who withdrew are still advertised.** Hrithik cancelled every slot on both events, yet Radhe Open Mic shows him TWICE on the home page and Mausami ki Masti shows him on the home card and under "The lineup". One shared rule for every PUBLIC lineup: only Performance rows with `cancelledAt` null, each artist once, and never a buy-in that is still unpaid (same confirmed rule the artist's Share Poster uses). Apply it to: home, event list, event page, organiser and artist public pages, posters, search, SEO/JSON-LD, emails and PDFs. List every lineup query and what you did with it. Organiser and artist dashboards keep their full history. No confirmed artists -> the existing empty lineup copy.
2. **An event that lost its venue vanishes from its city list.** The API returns `venue: null`, and `events/page.tsx` then filters on `e.venue?.city`. Return the city separately (never the venue name or address) and keep the event under its city with "Venue change in progress". Same on upcoming, home and search.
3. The home card for such an event says "VENUE TBD" -> "Venue change in progress".
4. **"All cities" as the first entry of the public city picker** (header). It exists on Find Gigs only. The choice persists like a city does.
5. Venue-lost event page: hide "Choose your section", "Spots Available", "197 left" and the seat counts while sales are paused; keep the message and say what ticket holders can expect: "Already have a ticket? It stays valid. We'll tell you the new venue or refund you." The sticky bottom bar squeezes the title to "C.." -> on phones show only the message, wrapping if needed.
6. Home "This week / Happening soon" lists a show on 30 January. "This week" only when it is within 7 days; otherwise use "Coming up".
7. Home small cards: the category line overlaps the "ILLUSTRATIVE" label and the label is cut off at the edge. Fix at 390 and 360 wide, also with a long city name.
8. The floating chat button covers card text (price, "Spots Available"). Keep it clear of card content near the bottom of the screen without hiding it.

Tests: a pure test for the public lineup rule (cancelled, duplicate, unpaid), one for the city rule, one spec at 390 and 1440 with routed data for 2, 4 and 5. Failing before, passing after. tsc, all `scripts/*.test.ts`, token check and ratchet (BASE_REF=origin/qa). Re-record a baseline only where the change is intended and say which.
Status file: head; the lineup query list; before/after; anything left.
