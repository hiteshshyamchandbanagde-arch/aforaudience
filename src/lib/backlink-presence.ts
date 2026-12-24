// Batch 3 item 7 - BackLink registers here while mounted, so the iOS
// installed-app header arrow is not shown twice on a page that has one.
let count = 0
const listeners = new Set<() => void>()

export function registerBackLink(): () => void {
  count++
  listeners.forEach((l) => l())
  return () => {
    count--
    listeners.forEach((l) => l())
  }
}
export function subscribeBackLink(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
export function backLinkOnPage(): boolean {
  return count > 0
}
