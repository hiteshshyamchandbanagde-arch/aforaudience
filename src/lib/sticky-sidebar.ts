// B6 item 10 (23 Dec phone test) - the desktop dashboard's left menu stays
// put while the page scrolls: sticky just under the site header, with its
// own scroll when it is taller than the screen. SiteNav publishes its real
// height as --afa-sitenav-h (it changes with nudge banners, language, etc.).
import type { CSSProperties } from 'react'

export const SITENAV_HEIGHT_VAR = '--afa-sitenav-h'

export const STICKY_SIDEBAR_STYLE: CSSProperties = {
  position: 'sticky',
  top: `var(${SITENAV_HEIGHT_VAR}, 0px)`,
  alignSelf: 'flex-start',
  height: `calc(100vh - var(${SITENAV_HEIGHT_VAR}, 0px))`,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
}
