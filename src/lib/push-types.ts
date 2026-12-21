// The push payload shape, shared by src/lib/push.ts (which sends) and the
// pure message builders (src/lib/push-messages.ts). public/sw.js reads the
// same { title, body, url } by convention.
export interface PushPayload {
  title: string
  body: string
  url?: string // where notificationclick should focus/open
}
