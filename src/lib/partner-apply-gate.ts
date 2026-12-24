// 24 Dec 2026 - profile Apply (organiser / venue owner / artist) asked a
// verified user for a phone when tapped before /api/users/me had loaded:
// the check read the initial "no phone" state. The tap now waits for the
// first load to settle, then decides. Pure, self-tested in
// scripts/partner-apply-gate.test.ts. The verified-phone rule itself is
// unchanged (partnerPhoneRequirement); the apply APIs still refuse without
// a verified phone (403 PHONE_REQUIRED / PHONE_VERIFICATION_UNAVAILABLE),
// which the page turns into the phone step (phoneRefusal).
import { partnerPhoneRequirement } from './phone-gate'

export type PhoneFacts = { phone: string | null; isVerified: boolean }

/**
 * After the load settled: 'step' = show the phone step now; 'go' = call the
 * apply API. `facts` null = /api/users/me never answered: let the server
 * decide (it refuses without a verified phone and the page shows the step).
 */
export function partnerApplyDecision(facts: PhoneFacts | null): 'go' | 'step' {
  if (facts === null) return 'go'
  // smsOtpEnabled only picks WHICH step (save box vs "temporarily
  // unavailable"); verified or not is the same either way.
  return partnerPhoneRequirement(facts, { smsOtpEnabled: true }).ok ? 'go' : 'step'
}

/** A one-shot promise that the first load resolves (later resolves are ignored). */
export function createLoadGate<T>(): { promise: Promise<T>; resolve: (v: T) => void; readonly settled: boolean } {
  let settle!: (v: T) => void
  let settled = false
  const promise = new Promise<T>((r) => { settle = r })
  return {
    promise,
    resolve(v: T) {
      if (settled) return
      settled = true
      settle(v)
    },
    get settled() { return settled },
  }
}
