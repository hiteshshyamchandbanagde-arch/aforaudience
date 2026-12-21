// BUG-2612-035 - every approve / reject / accept / decline asks first in the
// shared in-app dialog (useConfirm / usePrompt, src/components/ConfirmDialog),
// naming the action and its target. This file is the copy: one place so the
// admin board, organiser applications and venue requests can't drift.
//   "Approve Poonam's Venue Owner application?"
//   "Reject note on 'Radhe Open Mic Jan'?"
//   "Decline Mausami's request for 28 Dec?"
// Reject / decline use the destructive (red outline) button.

export type ConfirmAction = 'approve' | 'reject' | 'accept' | 'decline'

export type ConfirmActionCopy = { title: string; confirmLabel: string; destructive: boolean }

export function isDestructiveAction(action: ConfirmAction): boolean {
  return action === 'reject' || action === 'decline'
}

/** "{name}" style placeholders; unknown placeholders stay as they are. */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? vars[key] : m))
}

/** "Poonam" -> "Poonam's", "James" -> "James'", blank -> "this". */
export function possessive(name: string | null | undefined): string {
  const n = (name ?? '').trim()
  if (!n) return 'this'
  return /s$/i.test(n) ? `${n}'` : `${n}'s`
}

const VERB: Record<ConfirmAction, string> = { approve: 'Approve', reject: 'Reject', accept: 'Accept', decline: 'Decline' }

/** Admin Pending Approvals (organiser / venue owner / artist). English: the admin board is not localised. */
export function adminApprovalConfirm(action: 'approve' | 'reject', name: string | null | undefined, roleLabel: string): ConfirmActionCopy {
  return { title: `${VERB[action]} ${possessive(name)} ${roleLabel} application?`, confirmLabel: VERB[action], destructive: isDestructiveAction(action) }
}

/** Admin genre requests. */
export function adminGenreConfirm(action: 'approve' | 'reject', genre: string): ConfirmActionCopy {
  return { title: `${VERB[action]} the genre '${genre.trim()}'?`, confirmLabel: VERB[action], destructive: isDestructiveAction(action) }
}

/** Admin event special notes. */
export function adminNoteConfirm(action: 'approve' | 'reject', eventTitle: string): ConfirmActionCopy {
  return { title: `${VERB[action]} note on '${eventTitle.trim()}'?`, confirmLabel: VERB[action], destructive: isDestructiveAction(action) }
}

/**
 * Localised sites: the title comes from the dictionary (whole sentence, so
 * each language places the name and date itself), the button label is the
 * page's own Accept / Decline / Approve / Reject label.
 */
export function localisedConfirm(action: ConfirmAction, titleTemplate: string, vars: Record<string, string>, confirmLabel: string): ConfirmActionCopy {
  return { title: fillTemplate(titleTemplate, vars), confirmLabel, destructive: isDestructiveAction(action) }
}
