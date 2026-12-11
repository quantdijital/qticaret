import { ownStoreName } from "./store-name"

/**
 * The shop panel's web app manifest (adr/0094 §2): what a phone shows
 * when the panel is added to its home screen. One panel build serves every
 * shop, so the manifest is the shop's, from `GET /admin/public-config/manifest`:
 * its name and brand colour; the icons are the platform's, shipped with
 * the panel (`apps/panel/public/icons`). Nothing in it is private: the
 * shop's name and colour are on its storefront anyway.
 */

/** The name a shop without one of its own is installed under. */
export const PANEL_FALLBACK_NAME = "Quant Ticaret Panel"
const PANEL_FALLBACK_SHORT_NAME = "Quant Panel"
/** The platform's brand colour (appearance's default), for a value that is no colour. */
export const PANEL_FALLBACK_COLOR = "#2f6feb"

// What a home screen shows under the icon before it cuts the name
const SHORT_NAME_MAX = 12

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export interface PanelManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: "any" | "maskable"
}

export interface PanelManifest {
  id: string
  name: string
  short_name: string
  description: string
  lang: string
  dir: "ltr"
  start_url: string
  scope: string
  display: "standalone"
  orientation: "any"
  theme_color: string
  background_color: string
  icons: PanelManifestIcon[]
}

export const PANEL_MANIFEST_ICONS: readonly PanelManifestIcon[] = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
]

/** A name cut for under the icon: whole words while they fit, else its first letters. */
export function shortNameOf(name: string): string {
  if (name.length <= SHORT_NAME_MAX) {
    return name
  }
  const words = name.split(/\s+/)
  let short = ""
  for (const word of words) {
    const next = short ? `${short} ${word}` : word
    if (next.length > SHORT_NAME_MAX) {
      break
    }
    short = next
  }
  return short || name.slice(0, SHORT_NAME_MAX)
}

export interface PanelManifestInput {
  /** The store's name as Medusa keeps it (the engine's placeholder counts as none). */
  storeName: string | null | undefined
  /** The appearance section's `brand_color`. */
  brandColor: string | null | undefined
}

/** The manifest for this shop's panel. */
export function panelManifest(input: PanelManifestInput): PanelManifest {
  const own = ownStoreName(input.storeName)?.slice(0, 80) ?? null
  const name = own ?? PANEL_FALLBACK_NAME
  const color =
    input.brandColor && HEX_COLOR.test(input.brandColor)
      ? input.brandColor.toLowerCase()
      : PANEL_FALLBACK_COLOR
  return {
    id: "/",
    name,
    short_name: own ? shortNameOf(own) : PANEL_FALLBACK_SHORT_NAME,
    description: "Mağaza yönetim paneli",
    lang: "tr",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    theme_color: color,
    background_color: color,
    icons: [...PANEL_MANIFEST_ICONS],
  }
}
