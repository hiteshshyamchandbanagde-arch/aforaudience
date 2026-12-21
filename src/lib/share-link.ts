// GEN-2612-016 - Share a link: the Web Share API where the device has it
// (phones), else copy the link to the clipboard. `nav` is injectable so
// scripts/share-link.test.ts can run it without a browser.

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

type NavLike = {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>
  clipboard?: { writeText(text: string): Promise<void> }
}

export async function shareLink(
  data: { url: string; title?: string; text?: string },
  nav: NavLike | undefined = typeof navigator !== 'undefined' ? (navigator as unknown as NavLike) : undefined,
): Promise<ShareResult> {
  if (nav?.share) {
    try {
      await nav.share(data)
      return 'shared'
    } catch (err) {
      // The user closed the share sheet: not an error, nothing to do.
      if ((err as { name?: string })?.name === 'AbortError') return 'cancelled'
      // Otherwise fall through to copying the link.
    }
  }
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(data.url)
      return 'copied'
    } catch {
      return 'failed'
    }
  }
  return 'failed'
}
