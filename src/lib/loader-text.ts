// BUG-2612-039 - the v2 loader's line. "Finding shows near you" is the
// home page's line and is used only when the caller gave no label at all.
// A page that names its own loading text (the organiser event page passes
// dashboardChrome.loading, "Loading...") keeps it: before this, "Loading..."
// was swapped for the home line, so saving an event edit looked like a
// flash of the home page before the event page.
export const HOME_LOADER_TEXT = 'Finding shows near you'
export const DEFAULT_LOADER_LABEL = 'Loading...'

export function v2LoaderText(label?: string | null): string {
  return label && label.trim() ? label : HOME_LOADER_TEXT
}
