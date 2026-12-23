// B7 FIX-2 (Hitesh, 23 Dec) - tap the ticket QR to open it full screen.
// Pure parts of the full-screen view (src/components/TicketQrFullscreen.tsx):
// the caption under the QR and the QR size that fits the screen.

export type QrFullscreenTicket =
  | { kind: 'buyer'; eventTitle: string; people: number; ref: string }
  | { kind: 'guest'; eventTitle: string; host: string; ref: string }

export interface QrFullscreenCopy {
  admitN: string // "Admit {n}"
  guestAdmit: string // "Guest of {host}, Admit 1"
}

/** The three lines under the full-screen QR: event, who it admits, the ref. */
export function qrFullscreenLines(t: QrFullscreenTicket, copy: QrFullscreenCopy): { title: string; admit: string; ref: string } {
  const admit =
    t.kind === 'guest'
      ? copy.guestAdmit.replace('{host}', t.host)
      : copy.admitN.replace('{n}', String(Math.max(1, Math.floor(t.people) || 1)))
  return { title: t.eventTitle, admit, ref: t.ref }
}

/**
 * The QR's side in CSS px: as large as the screen allows, leaving room
 * for the caption below it (about 40% of the height on a phone) and the
 * close button. The white quiet zone is inside the image, so this is the
 * whole image. Never under 160 px, never over 720 px.
 */
export function qrFullscreenSize(viewportWidth: number, viewportHeight: number): number {
  const byWidth = viewportWidth - 32
  const byHeight = viewportHeight * 0.6 - 48
  return Math.round(Math.min(720, Math.max(160, Math.min(byWidth, byHeight))))
}

/** The history-state marker the view pushes so the phone's back button closes it. */
export const QR_FULLSCREEN_STATE = 'afaQrFullscreen'
