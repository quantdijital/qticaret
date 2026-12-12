/**
 * What a shop owner chooses about the panel's look (docs/18 §5); the theme
 * engine derives everything else. Stored in the backend's `appearance`
 * settings section, whose Zod schema mirrors these values.
 */

export const THEME_RADII = ["sharp", "soft", "round"] as const
export type ThemeRadius = (typeof THEME_RADII)[number]

export const THEME_DENSITIES = ["comfortable", "compact"] as const
export type ThemeDensity = (typeof THEME_DENSITIES)[number]

export const THEME_MODES = ["light", "dark", "system"] as const
export type ThemeMode = (typeof THEME_MODES)[number]

export const THEME_SIDEBARS = ["dark", "light", "brand"] as const
export type ThemeSidebar = (typeof THEME_SIDEBARS)[number]

/**
 * The tone of the page, cards and menus: a trace of the brand hue (the
 * panel's first look), plain grey, or a fixed warm or cool grey. The
 * brand colour stays on buttons, links and charts whichever is chosen.
 */
export const THEME_SURFACES = ["brand", "neutral", "warm", "cool"] as const
export type ThemeSurface = (typeof THEME_SURFACES)[number]

/** The panel's first brand colour (a saved look still on it never chose one). */
export const DEFAULT_BRAND_COLOR = "#2f6feb"

/**
 * What fills the main buttons: the ink of the text (the panel's look from
 * 2026-12) or the shop's brand colour. The brand colour keeps links, the
 * open menu item's icon, counts, charts and the keyboard outline either way.
 */
export const THEME_BUTTONS = ["ink", "brand"] as const
export type ThemeButton = (typeof THEME_BUTTONS)[number]

/**
 * A saved look from before the button choice existed: a shop that picked a
 * colour of its own keeps it on its buttons (nothing it chose changes
 * unannounced); one still on the default colour, or with none, gets the new
 * ink buttons. Mirrors the server's `upgrade` (platform-settings
 * appearance.ts); both are held to `__tests__/saved-look-buttons.cases.json`.
 */
export const buttonForSavedLook = (brandColor: string): ThemeButton => {
  const color = brandColor.trim().toLowerCase()
  return color === "" || color === DEFAULT_BRAND_COLOR ? "ink" : "brand"
}

/** The menu open with its labels, icons only, or icons that open it while pointed at. */
export const SIDEBAR_MODES = ["expanded", "collapsed", "auto"] as const
export type SidebarMode = (typeof SIDEBAR_MODES)[number]

export interface AppearanceSettings {
  /** `#rrggbb`, lower case. */
  brand_color: string
  radius: ThemeRadius
  density: ThemeDensity
  mode: ThemeMode
  /** The navigation's surface: ink, page-light, or the brand colour. */
  sidebar: ThemeSidebar
  /** How the menu behaves on a wide screen; a phone always opens it as a sheet. */
  sidebar_mode: SidebarMode
  /** The surfaces' tone; a row saved before it existed reads `brand`. */
  surface: ThemeSurface
  /** The main buttons' fill; a row saved before it existed reads `buttonForSavedLook`. */
  button: ThemeButton
  logo_light_url: string | null
  logo_dark_url: string | null
  /** The storefront's site icon (a PNG from the media library); none: the storefront's own. */
  favicon_url: string | null
}

export const BRAND_COLOR_PATTERN = /^#[0-9a-f]{6}$/

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  brand_color: DEFAULT_BRAND_COLOR,
  radius: "soft",
  density: "comfortable",
  mode: "system",
  sidebar: "light",
  sidebar_mode: "expanded",
  surface: "brand",
  button: "ink",
  logo_light_url: null,
  logo_dark_url: null,
  favicon_url: null,
}

/** Starting points, not themes: each goes through the engine like any colour. */
export const THEME_PRESETS: readonly { key: string; brand_color: string }[] = [
  { key: "ink", brand_color: "#2f6feb" },
  { key: "sea", brand_color: "#0f766e" },
  { key: "olive", brand_color: "#4d7c0f" },
  { key: "brick", brand_color: "#b42318" },
  { key: "saffron", brand_color: "#b45309" },
  { key: "plum", brand_color: "#6b21a8" },
]
