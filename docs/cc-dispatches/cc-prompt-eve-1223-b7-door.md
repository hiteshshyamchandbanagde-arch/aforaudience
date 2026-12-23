# CC dispatch: 23 Dec evening, B7 - door screen + guest card fixes from the 20:45 phone test

> Work on the EXISTING branch **`fix/phone-polish-1223`** (B6 also edits the check-in page and My Tickets, so these go in together). First rebase it on current `origin/qa` (B1+B2+B3 are merged now: keep both sides, B6's show-day rule AND B3's guest seats, row lock and guest list). **60-min limit.** Small commits, last one without `[wip]`. No migration, no workflow edits, no CI e2e. Locales last (all 12, one file per edit).

The guest-ticket flow itself PASSED on phones (buyer first "Admit 1 of 2", then guest "2 of 2 in"). Fix:

1. **Green banner is unreadable.** Near-black text on dark green. Use white text on every coloured check-in banner (green and red), WCAG AA at least 4.5:1, checked by a test on the token values. "Admit 1" (or "Admit N") is the largest line, then the name. The Check in button for a listed guest must look like a button.
2. **No payment reminder at the door.** For a PAY_AT_ENTRY / AT_ENTRY booking the banner must say how much to collect: "Collect ₹1,000 (cash or UPI)". Default rule (Hitesh may still change it, keep it in one pure function): the buyer pays the whole booking. Guest scan of such a booking: "Payment: with {host}". Show nothing for a booking paid online or free. If the app already records at-entry payment, use that state and do not ask twice.
3. **On-screen ticket QR has no quiet zone** (`TicketQr`: `margin: 0`) on a dark card. Give it a white quiet zone of 4 modules, and show the guest QR at 140 px or more, buyer QR at a scannable size too without breaking the card. `e2e/ticket-qr.spec.ts` reads the QR module by module from the image edge: update the reader for the margin, keep the check exact. Re-record only baselines that show this QR and say which.
4. **Guest card shows a cancelled venue.** "You're going as a guest" for an event that lost its venue still shows the old venue name. Show "Venue change in progress" and hide the old venue, same rule as the buyer's card (`isVenueLost`, `VENUE_LOST_SELECT`); also in the guest ticket PDF, and check the pending request card.
5. After someone is tagged at checkout, "Skip for now" should read "Done".
6. `checkin-window` (B6): check that a guest QR and the banner's Check in button also give the plain "Check-in opens on the day of the show" message.

Tests: a regression test per item (failing before, passing after). tsc, all `scripts/*.test.ts`, design-token check and ratchet (BASE_REF=origin/qa).
Status file: head; conflicts met in the rebase and how they were resolved; before/after per item; baselines changed.
