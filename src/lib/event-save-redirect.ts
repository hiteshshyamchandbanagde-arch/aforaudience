// BUG-2612-022 - where the organiser lands after Create event / Edit event
// save: that event's organiser page, never the public home page. One helper
// for both forms so they can't drift; with no usable id it falls back to the
// organiser dashboard, still not "/".
export const ORGANISER_DASHBOARD_PATH = '/dashboard/organiser'

export function eventSavedPath(id: unknown): string {
  if (typeof id !== 'string' || id.trim() === '') return ORGANISER_DASHBOARD_PATH
  return `${ORGANISER_DASHBOARD_PATH}/events/${encodeURIComponent(id.trim())}`
}

/** The new event's id from POST /api/events' body (the event itself). */
export function createdEventId(body: unknown): string | null {
  const b = body as { id?: unknown; event?: { id?: unknown } } | null
  const id = b?.id ?? b?.event?.id
  return typeof id === 'string' && id !== '' ? id : null
}
