// BUG-2612-037 - the venue and event forms have two save buttons (Publish /
// Save as Draft) but tracked one shared `saving` flag, so clicking
// "Save as Draft" turned the Publish button into "Publishing...". Each
// form now remembers WHICH button started the save; both stay disabled
// while either runs, and only the clicked one shows its busy label.

export type SaveAction = 'draft' | 'publish'

/**
 * The label for `button` while a save may be running.
 * `running` is the action in flight (null when nothing is saving).
 */
export function saveButtonLabel(
  button: SaveAction,
  running: SaveAction | null,
  idle: string,
  busy: string,
): string {
  return running === button ? busy : idle
}
