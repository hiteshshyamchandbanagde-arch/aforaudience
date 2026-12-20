// BUG-2612-027 (20 Dec 2026) - <html lang> must match the UI language from
// the first paint. The server HTML always says lang="en" (the layout stays
// static, the choice lives in localStorage), and LocaleProvider used to fix
// it only after hydration - its first effect run even wrote "en" back
// before the saved locale was read. Chrome decides a page's language at
// load, so on a phone whose Chrome language is Hindi it judged pages and
// the welcome screen by that stale value and offered "Translate".
// This inline script (in <head>, before any body content) sets the saved
// locale before paint; LocaleProvider keeps it in sync after that.
// Pure module (no imports beyond locales) so scripts/html-lang.test.ts
// runs without a browser.
import { DEFAULT_LOCALE, VALID_LOCALE_IDS } from "./locales"

export const LOCALE_STORAGE_KEY = "afa-locale"

/** The lang a stored value resolves to (anything unknown is the default). */
export function htmlLangFor(stored: string | null | undefined): string {
  return stored && VALID_LOCALE_IDS.indexOf(stored) !== -1 ? stored : DEFAULT_LOCALE
}

/** Inline pre-paint script: same rule as htmlLangFor, read from localStorage. */
export function htmlLangInlineScript(): string {
  return `(function(){try{var l=localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});var ok=${JSON.stringify(VALID_LOCALE_IDS)};document.documentElement.lang=(l&&ok.indexOf(l)!==-1)?l:${JSON.stringify(DEFAULT_LOCALE)}}catch(e){}})()`
}
