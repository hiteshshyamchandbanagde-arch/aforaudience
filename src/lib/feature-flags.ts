// Feature flags (night 21 Dec 2026, BUG-2612-054). Server-side only: a flag
// is ON when the env var FLAG_<NAME> is exactly '1'; anything else (unset,
// 'true', '0') is OFF. No NEXT_PUBLIC_ variant on purpose - server
// components / API routes read the flag and pass the boolean to client
// components (as a prop or in a JSON response).
//
// Flags in use:
//   CANCEL_EVENT - organiser "Cancel event" (BUG-2612-054 B). OFF on QA and
//                  production until Hitesh's phone check.
//   FAQ          - /help (+ /faq) and its entry points (GEN-2612-009). OFF:
//                  /help is a 404 and no link points at it.
//   INSTALL_PROMPT - install + notifications prompt after sign-in
//                  (GEN-2612-013).
export type FlagName = 'CANCEL_EVENT' | 'FAQ' | 'INSTALL_PROMPT'

export function isFlagOn(name: FlagName, env: Record<string, string | undefined> = process.env): boolean {
  return env[`FLAG_${name}`] === '1'
}
