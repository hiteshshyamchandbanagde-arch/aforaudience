// BUG-2612-002 - headings whose translated text contains the brand name
// ("Welcome to AforAudience", "AforAudience में आपका स्वागत है", ...) render
// the name as the red-A BrandWordmark. Splitting the translated string keeps
// the whole heading translatable: only the brand-name part is swapped.

export const BRAND_NAME = 'AforAudience'

/** [before, after] around the first brand name, or null when the text has none. */
export function splitBrandHeading(text: string): [string, string] | null {
  const at = text.indexOf(BRAND_NAME)
  if (at < 0) return null
  return [text.slice(0, at), text.slice(at + BRAND_NAME.length)]
}
