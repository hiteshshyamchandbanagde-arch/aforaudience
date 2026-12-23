// B6 item 1 (23 Dec phone test) - what the Edit page sends as `publish`.
// "Save & Publish" on a DRAFT used to send nothing, so the event was saved
// but stayed DRAFT. "Save as Draft" on a DRAFT sent publish:false, which ran
// the unpublish check and showed the "Unpublishing would hide it" error.
export type EditSaveAction = 'publish' | 'draft'

/** `publish` value for PATCH /api/events/[id]; undefined = leave status alone. */
export function publishFlagForEditSave(status: string | null | undefined, action: EditSaveAction): boolean | undefined {
  if (status === 'CANCELLED') return undefined
  if (action === 'publish') return true
  // Already a draft: just save the fields, never "unpublish" it.
  if (status === 'DRAFT') return undefined
  return false
}

/** Server side: unpublishing a DRAFT is a plain save, never blocked. */
export function isAlreadyDraft(status: string | null | undefined): boolean {
  return status === 'DRAFT'
}
