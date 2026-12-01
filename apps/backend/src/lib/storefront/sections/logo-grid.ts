import { z } from "@medusajs/framework/zod"
import { image, optional, shopText, text, title } from "../layout-fields"
import { storefrontLink } from "../menus"
import { bodyFields } from "./look"
import { VARIANT_ERROR, defaultVariant } from "./variants"
import type { SectionVariant, VariantBranch } from "./variants"

/**
 * The logo wall (`logo_grid`, satış sitesi planı c): two to twenty-four
 * marks from the shop's media library (`layout-check`: each one of its
 * uploads), each with its name and an optional link; rows of tiles or one
 * sliding row. Needs `storefront.marketing_sections` (`requires.ts`).
 * Mirrors `@qticaret/types`' `LOGO_GRID_LIMITS`, `LOGO_GRID_SETTINGS` and
 * `LOGO_GRID_DEFAULTS`; a unit test keeps them equal.
 */
export const LOGO_GRID_LIMITS = {
  items: { min: 2, max: 24 },
  eyebrow: 60,
  intro: 240,
  name: 48,
} as const

export const LOGO_GRID_SETTINGS = {
  columns: ["4", "5", "6"],
  columns_mobile: ["2", "3"],
  size: ["small", "medium", "large"],
  grayscale: ["on", "off"],
  tiles: ["plain", "boxed"],
  speed: ["slow", "medium", "fast"],
} as const satisfies Record<string, readonly [string, ...string[]]>

type Setting = keyof typeof LOGO_GRID_SETTINGS
type Step<S extends Setting> = (typeof LOGO_GRID_SETTINGS)[S][number]

export const LOGO_GRID_DEFAULTS: { readonly [S in Setting]: Step<S> } = {
  columns: "5",
  columns_mobile: "2",
  size: "medium",
  grayscale: "on",
  tiles: "plain",
  speed: "medium",
}

const SETTING_ERROR = { error: "storefront_layout.section_invalid" }

const setting = <S extends Setting>(name: S) => {
  const steps: readonly unknown[] = LOGO_GRID_SETTINGS[name]
  return z
    .custom<Step<S>>((value) => steps.includes(value), SETTING_ERROR)
    .default(LOGO_GRID_DEFAULTS[name])
}

/** What both variants hold, under the same names (switching keeps them). */
const common = {
  ...bodyFields,
  type: z.literal("logo_grid"),
  title,
  intro: optional(shopText(LOGO_GRID_LIMITS.intro)),
  eyebrow: optional(shopText(LOGO_GRID_LIMITS.eyebrow)),
  items: z
    .array(
      z
        .object({
          // The mark's words for a screen reader are its name; the picture's own alt is kept
          image,
          name: text(LOGO_GRID_LIMITS.name),
          link: optional(storefrontLink),
        })
        .strict()
    )
    .min(LOGO_GRID_LIMITS.items.min)
    .max(LOGO_GRID_LIMITS.items.max),
  columns: setting("columns"),
  columns_mobile: setting("columns_mobile"),
  size: setting("size"),
  grayscale: setting("grayscale"),
  tiles: setting("tiles"),
  speed: setting("speed"),
}

/** Rows of even tiles. */
const grid = z.object({ ...common, variant: defaultVariant("logo_grid") }).strict()

/** One row sliding by itself (CSS only), stopped on demand. */
const marquee = z.object({ ...common, variant: z.literal("marquee") }).strict()

export const LOGO_GRID_BRANCHES: Readonly<Record<SectionVariant<"logo_grid">, VariantBranch>> = {
  grid,
  marquee,
}

export const logoGrid = z.discriminatedUnion("variant", [grid, marquee], VARIANT_ERROR)

export type LogoGridSection = z.infer<typeof logoGrid>

/** Every picture the wall shows (each from the media library, `layout-check`). */
export const logoGridImages = (section: LogoGridSection): string[] =>
  section.items.map((each) => each.image.url)
