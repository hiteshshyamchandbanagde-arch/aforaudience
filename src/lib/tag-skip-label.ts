// B7 item 5 (23 Dec) - after someone is tagged at checkout the "Skip for
// now" button under the tagger reads "Done". Pure for the self-test.
export function tagSkipLabel(taggedCount: number, copy: { tagSkipForNow: string; tagDone: string }): string {
  return taggedCount > 0 ? copy.tagDone : copy.tagSkipForNow
}
