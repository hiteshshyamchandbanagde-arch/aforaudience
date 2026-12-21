import { readFile } from 'fs/promises'
import path from 'path'
import { NEW_LOGO_ASSETS } from '@/lib/new-logo-preview'
// Lives under src/app/api/posters/ with the routes it serves: Satori can't
// read CSS custom properties, so pixel sizes here are exempt from the
// design-token rules like the rest of this folder (check-design-tokens.js).

// BUG-2612-051 - the share posters (next/og / Satori) show the CURRENT
// logo, the same arch-A mark the app header shows since the new-logo
// default (NewLogoMark.tsx, NEW_LOGO_ASSETS). They used to draw the old
// Spotlight & Crowd SVG from brand-logo.ts. The 512 px file is read from
// public/ and inlined as a data URL (Satori has no access to the site's
// own URLs at render time).

let logoSrc: Promise<string> | null = null
/** The current logo mark as a PNG data URL, for <PosterLogoTile src>. */
export function loadPosterLogoSrc(): Promise<string> {
  if (!logoSrc) {
    const file = path.join(process.cwd(), 'public', ...NEW_LOGO_ASSETS.mark512.split('/').filter(Boolean))
    logoSrc = readFile(file).then((b) => `data:image/png;base64,${b.toString('base64')}`)
    logoSrc.catch(() => { logoSrc = null })
  }
  return logoSrc
}

/** 48px mark, shown before the "AforAudience" wordmark. */
export function PosterLogoTile({ src }: { src: string }) {
  return (
    <div style={{ display: 'flex', width: '48px', height: '48px', marginRight: '16px' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page */}
      <img src={src} width={48} height={48} alt="" />
    </div>
  )
}

/**
 * Faint oversized mark in the background (organiser poster), so the
 * coming-soon state never reads as empty.
 */
export function PosterLogoWatermark({ src, opacity = 0.06 }: { src: string; opacity?: number }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', right: '-60px', bottom: '120px', opacity }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori image, not a page */}
      <img src={src} width={520} height={520} alt="" />
    </div>
  )
}
