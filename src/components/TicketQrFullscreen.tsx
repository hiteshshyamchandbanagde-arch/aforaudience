'use client'

// B7 FIX-2 (Hitesh, 23 Dec) - tap the ticket QR to open it full screen.
// Plain white background in both themes, the QR as large as the screen
// allows (its white quiet zone is in the image), then the event name,
// "Admit N" / "Guest of {host}, Admit 1" and the ref in large text.
// Closes with the X, a tap outside the QR, Esc and the phone's back
// button (a history entry is pushed, so back closes the view and does not
// leave the page). The screen is kept awake while it is open (Wake Lock,
// released on close, silent where unsupported). The QR is drawn on the
// device, so it works offline from the saved tickets.
// Pure rules: src/lib/qr-fullscreen.ts; tests: scripts/qr-fullscreen.test.ts,
// e2e/ticket-qr-fullscreen.spec.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import Button from '@/components/ui/Button'
import { qrFullscreenLines, qrFullscreenSize, QR_FULLSCREEN_STATE, type QrFullscreenTicket } from '@/lib/qr-fullscreen'

export const QR_QUIET_ZONE = 4

export interface TicketQrCopy {
  admitN: string
  guestAdmit: string
  tapToEnlarge: string
  openLabel: string // "Open the ticket QR full screen"
  closeLabel: string // "Close"
}

type WakeLockSentinelLike = { release: () => Promise<void> }
type WakeLockNav = Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } }

/** True while the view's own history entry is the current one. */
const onTop = () => !!(history.state as Record<string, unknown> | null)?.[QR_FULLSCREEN_STATE]

/** The small inline QR (white quiet zone of 4 modules drawn into the image). */
export function TicketQrImage({ value, size }: { value: string; size: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(value, { margin: QR_QUIET_ZONE, width: size * 2, color: { dark: '#000000', light: '#ffffff' } }).then((url) => { // token-ok(hex-color-literal): QR pixels need pure black on white for scanners, not a themed CSS colour
      if (!cancelled) setDataUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [value, size])
  if (!dataUrl) return <div style={{ width: size, height: size, background: 'var(--afa-tint-08)', borderRadius: 'var(--afa-radius-sm)' }} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={dataUrl} alt="" width={size} height={size} style={{ display: 'block', borderRadius: 'var(--afa-radius-xs)' }} />
}

/** The inline QR as a real button, "Tap to enlarge" under it; opens the full-screen view. */
export function TicketQrButton({ value, size, ticket, copy }: { value: string; size: number; ticket: QrFullscreenTicket; copy: TicketQrCopy }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setOpen(false)
    wrapRef.current?.querySelector<HTMLButtonElement>('[data-afa-qr-open]')?.focus()
  }, [])
  return (
    <div ref={wrapRef} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--afa-space-1)' }}>
      <Button
        // bare-reason: the QR image is the whole button (tap to enlarge); no variant has an image-only look
        variant="bare"
        fullWidth={false}
        type="button"
        data-afa-qr-open
        aria-label={copy.openLabel}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        // The buyer card is a role=link div that opens the event on Enter/Space.
        onKeyDown={(e) => e.stopPropagation()}
        style={{ padding: 0, margin: 0, border: 'none', background: 'none', cursor: 'zoom-in', borderRadius: 'var(--afa-radius-xs)', lineHeight: 0 }}
      >
        <TicketQrImage value={value} size={size} />
      </Button>
      <span data-afa-qr-hint style={{ fontSize: 'var(--afa-text-caption)', color: 'var(--afa-text-muted)', textAlign: 'center' }}>
        {copy.tapToEnlarge}
      </span>
      {open && <TicketQrFullscreen value={value} ticket={ticket} copy={copy} onClose={close} />}
    </div>
  )
}

export default function TicketQrFullscreen({ value, ticket, copy, onClose }: { value: string; ticket: QrFullscreenTicket; copy: TicketQrCopy; onClose: () => void }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [side, setSide] = useState(() => (typeof window === 'undefined' ? 320 : qrFullscreenSize(window.innerWidth, window.innerHeight)))
  const sheetRef = useRef<HTMLDivElement>(null)
  const lines = qrFullscreenLines(ticket, copy)

  useEffect(() => {
    const onResize = () => setSide(qrFullscreenSize(window.innerWidth, window.innerHeight))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(value, { margin: QR_QUIET_ZONE, width: 1024, color: { dark: '#000000', light: '#ffffff' } }).then((url) => { // token-ok(hex-color-literal): QR pixels need pure black on white for scanners, not a themed CSS colour
      if (!cancelled) setDataUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [value])

  // Back button: push a history entry (once, also under a StrictMode
  // re-mount); when back pops it, the view closes and the page stays.
  // Closing any other way goes back over that entry first, so no stale
  // entry is left and back then behaves as before.
  const dismiss = useCallback(() => {
    if (onTop()) history.back()
    else onClose()
  }, [onClose])
  useEffect(() => {
    if (!onTop()) history.pushState({ [QR_FULLSCREEN_STATE]: true }, '')
    const onPop = () => {
      if (!onTop()) onClose()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [onClose])

  // Esc closes; focus starts on the close button; page scroll is held.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('keydown', onKey)
    sheetRef.current?.querySelector<HTMLButtonElement>('[data-afa-qr-close]')?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [dismiss])

  // Keep the screen awake while open; released on close; silent if unsupported.
  useEffect(() => {
    let lock: WakeLockSentinelLike | null = null
    let done = false
    const request = () => {
      ;(navigator as WakeLockNav).wakeLock?.request('screen').then((l) => {
        if (done) l.release().catch(() => {})
        else lock = l
      }).catch(() => {})
    }
    request()
    // The browser drops the lock when the tab is hidden; ask again on return.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !done) request()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', onVisible)
      lock?.release().catch(() => {})
    }
  }, [])

  if (typeof document === 'undefined') return null
  return createPortal(
    <div
      ref={sheetRef}
      role="dialog"
      aria-modal="true"
      aria-label={lines.title}
      data-afa-qr-fullscreen
      onClick={(e) => {
        // A portal still bubbles through the React tree: keep taps here off the ticket card.
        e.stopPropagation()
        if (e.target === e.currentTarget) dismiss()
      }}
      // Same for keys: Enter on the X must not reach the ticket card. Esc is
      // handled here because stopping it here keeps it off the document listener.
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') dismiss()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: '#ffffff', // token-ok(hex-color-literal): plain white in both themes so a door scanner reads the QR
        color: '#000000', // token-ok(hex-color-literal): black text on the fixed white sheet, both themes
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--afa-space-4)',
        padding: 'var(--afa-space-4)',
        overflowY: 'auto',
      }}
    >
      <Button
        variant="icon"
        fullWidth={false}
        type="button"
        data-afa-qr-close
        aria-label={copy.closeLabel}
        onClick={dismiss}
        style={{
          position: 'absolute',
          top: 'var(--afa-space-3)',
          right: 'var(--afa-space-3)',
          width: 'calc(var(--afa-space-40px) + var(--afa-space-1))',
          height: 'calc(var(--afa-space-40px) + var(--afa-space-1))',
          border: '2px solid #000000', // token-ok(hex-color-literal): black on the fixed white sheet, both themes
          borderRadius: '50%',
          background: '#ffffff', // token-ok(hex-color-literal): fixed white sheet, both themes
          color: '#000000', // token-ok(hex-color-literal): black on the fixed white sheet, both themes
          fontSize: 'var(--afa-text-title)',
          lineHeight: 1,
          cursor: 'pointer',
        }}
      >
        ✕
      </Button>
      {dataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img data-afa-qr-fullscreen-img src={dataUrl} alt="" width={side} height={side} style={{ display: 'block', width: side, height: side }} />
      ) : (
        <div style={{ width: side, height: side }} />
      )}
      <div style={{ textAlign: 'center', maxWidth: side + 32 }}>
        <p data-afa-qr-fullscreen-title style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-title)', fontWeight: 600 }}>{lines.title}</p>
        <p data-afa-qr-fullscreen-admit style={{ margin: 'var(--afa-space-2) 0 0', fontFamily: 'var(--font-display)', fontSize: 'var(--afa-text-display)', fontWeight: 700 }}>{lines.admit}</p>
        <p data-afa-qr-fullscreen-ref style={{ margin: 'var(--afa-space-2) 0 0', fontFamily: 'var(--font-mono)', fontSize: 'var(--afa-text-title)', fontWeight: 600, letterSpacing: '0.08em' }}>{lines.ref}</p>
      </div>
    </div>,
    document.body,
  )
}
