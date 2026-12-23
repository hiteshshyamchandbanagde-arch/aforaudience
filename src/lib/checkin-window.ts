// B6 item 9 (23 Dec phone test) - check-in opens on the day of the show,
// in the event's time zone. Events carry no zone of their own: every
// venue is in India, so the app zone (APP_TIME_ZONE, Asia/Kolkata) is the
// event's zone. Event.date may be stored as UTC midnight or IST midnight;
// both read as the same calendar day in IST. Before the show day the door
// screen says when it opens and the server refuses a scan; on and after
// the day it is open (late check-ins after midnight still work).
import { APP_TIME_ZONE } from './format-date'

/** "YYYY-MM-DD" of an instant in the given zone. */
export function dayKey(d: Date | string, timeZone: string = APP_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d))
}

export function checkInOpen(eventDate: Date | string, now: Date = new Date(), timeZone: string = APP_TIME_ZONE): boolean {
  return dayKey(now, timeZone) >= dayKey(eventDate, timeZone)
}

export const CHECKIN_NOT_OPEN = 'CHECKIN_NOT_OPEN'

/** The door header: "{n} of {total} people checked in · 1 ticket" (singular at 1). */
export function checkinPeopleLine(
  copy: { countPeopleCheckedIn: string; countPeopleCheckedInOneTicket: string },
  c: { checkedInPeople: number; people: number; tickets: number },
): string {
  const tpl = c.tickets === 1 ? copy.countPeopleCheckedInOneTicket : copy.countPeopleCheckedIn
  return tpl.replace('{n}', String(c.checkedInPeople)).replace('{total}', String(c.people)).replace('{tickets}', String(c.tickets))
}
