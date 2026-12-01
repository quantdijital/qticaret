/**
 * The logo wall (`logo_grid`, satış sitesi planı c): an optional title
 * and intro over two to twenty-four marks from the shop's media library
 * (customers, partners, carriers, press; never an SVG: the library takes
 * raster pictures), each with its name (its words for a screen reader)
 * and an optional link. Sector-free. Flagged
 * (`storefront.marketing_sections`, `section-requires.ts`).
 *
 * Variants (`SECTION_VARIANTS.logo_grid`): `grid`, rows of even tiles;
 * `marquee`, one row sliding by itself (CSS only), stopped under the
 * pointer, while focus is in it and by its pause button, still for a
 * shopper who asked for less motion. The contract's list: a new setting
 * goes here first, then into the backend's mirror
 * (`lib/storefront/sections/logo-grid.ts`, a test keeps them equal), then
 * into the themes. The panel's Turkish names are
 * `storefront.editor.logoGrid.<setting>.*`.
 *
 * Imports nothing at run time (the storefront takes it from the
 * `@qticaret/types/section-logos` subpath).
 */
import type { StoreLayoutImage, StoreLayoutLink } from "./layout.js"
import type { LogoGridVariant } from "./section-variants.js"

/** How many marks, and each text's longest. */
export const LOGO_GRID_LIMITS = {
  items: { min: 2, max: 24 },
  eyebrow: 60,
  intro: 240,
  name: 48,
} as const

export const LOGO_GRID_SETTINGS = {
  /** Marks in a row from 1024 px (the grid). */
  columns: ["4", "5", "6"],
  /** Marks in a row on a phone (the grid). */
  columns_mobile: ["2", "3"],
  /** How tall each mark stands. */
  size: ["small", "medium", "large"],
  /** The marks grey until the pointer or focus is on them (`on`), or in their colours (`off`). */
  grayscale: ["on", "off"],
  /** Each mark on a framed tile (`boxed`) or on the ground alone (`plain`). */
  tiles: ["plain", "boxed"],
  /** How fast the sliding row travels (the marquee). */
  speed: ["slow", "medium", "fast"],
} as const satisfies Record<string, readonly [string, ...string[]]>

export type LogoGridSetting = keyof typeof LOGO_GRID_SETTINGS
export type LogoGridStep<S extends LogoGridSetting> = (typeof LOGO_GRID_SETTINGS)[S][number]

/** A new wall's settings, and what one without them reads as. */
export const LOGO_GRID_DEFAULTS: { readonly [S in LogoGridSetting]: LogoGridStep<S> } = {
  columns: "5",
  columns_mobile: "2",
  size: "medium",
  grayscale: "on",
  tiles: "plain",
  speed: "medium",
}

export const LOGO_GRID_SETTING_NAMES = Object.keys(LOGO_GRID_SETTINGS) as LogoGridSetting[]

export type LogoGridSettings = { [S in LogoGridSetting]: LogoGridStep<S> }

/** Every setting as a reader takes it: one missing or off this build's list reads as its default. */
export function logoGridSettingsOf(
  section: Partial<Record<LogoGridSetting, unknown>>
): LogoGridSettings {
  const settings: Partial<Record<LogoGridSetting, string>> = {}
  for (const name of LOGO_GRID_SETTING_NAMES) {
    const steps: readonly unknown[] = LOGO_GRID_SETTINGS[name]
    settings[name] = steps.includes(section[name])
      ? (section[name] as string)
      : LOGO_GRID_DEFAULTS[name]
  }
  return settings as LogoGridSettings
}

/** One mark: the library picture, its name, an optional link. */
export interface StoreLogoGridItem {
  image: StoreLayoutImage
  name: string
  /** The shop's link; null (or a broken one): the mark links nowhere. */
  link: StoreLayoutLink | null
}

/** The logo wall in `GET /store/storefront-layout`. */
export type StoreLogoGridSection = {
  id: string
  type: "logo_grid"
  /** Absent: `grid`. */
  variant?: LogoGridVariant
  /** None: no heading (named for screen readers by the storefront). */
  title: string | null
  intro: string | null
  eyebrow?: string | null
  items: StoreLogoGridItem[]
} & Partial<LogoGridSettings>
