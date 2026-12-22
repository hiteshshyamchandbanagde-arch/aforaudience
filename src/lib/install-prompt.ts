// GEN-2612-013 (22 Dec 2026) - install + notifications prompt after sign-in
// (flag INSTALL_PROMPT, shown to everyone). Pure decision so every
// platform x installed x permission x dismissed case is self-tested;
// the component (components/pwa/PostSignInPrompt.tsx) only gathers the
// inputs and renders the step.

export type PromptPlatform = 'ios' | 'android' | 'desktop'
export type PromptPermission = 'default' | 'granted' | 'denied' | 'unsupported'

export type PromptEnv = {
  signedIn: boolean
  platform: PromptPlatform
  installed: boolean // display-mode standalone (or navigator.standalone on iOS)
  canInstall: boolean // a beforeinstallprompt event is waiting
  permission: PromptPermission
  dismissedAt: number | null // "Not now" time, ms
  now: number
}

// 'ios-steps'       - Add-to-Home-Screen steps sheet (iPhone/iPad, not installed)
// 'android-install' - one-tap Install (beforeinstallprompt available)
// 'notifications'   - "Allow notifications" (installed, desktop, or a
//                     browser that can't install but can notify)
export type PromptStep = 'none' | 'ios-steps' | 'android-install' | 'notifications'

export const PROMPT_DISMISS_KEY = 'afa_install_prompt_dismissed_at'
export const PROMPT_DISMISS_MS = 7 * 24 * 60 * 60 * 1000

export function promptStep(env: PromptEnv): PromptStep {
  if (!env.signedIn) return 'none'
  if (env.dismissedAt !== null && Number.isFinite(env.dismissedAt) && env.now - env.dismissedAt < PROMPT_DISMISS_MS && env.now >= env.dismissedAt) {
    return 'none'
  }
  if (!env.installed) {
    // iPhone only sends web push from an installed app, so the steps sheet
    // comes first and nothing else is offered until it is installed.
    if (env.platform === 'ios') return 'ios-steps'
    if (env.platform === 'android' && env.canInstall) return 'android-install'
  }
  if (env.permission === 'default') return 'notifications'
  return 'none'
}

export function detectPlatform(userAgent: string, maxTouchPoints = 0): PromptPlatform {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios'
  // iPadOS 13+ reports itself as a Mac; a touch screen gives it away.
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios'
  if (/Android/i.test(userAgent)) return 'android'
  return 'desktop'
}

// localStorage value -> timestamp; junk reads as "never dismissed".
export function parseDismissedAt(raw: string | null): number | null {
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}
