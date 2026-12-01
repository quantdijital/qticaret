import { z } from "@medusajs/framework/zod"
import { image, optional, shopText, text, title } from "../layout-fields"
import { bodyFields } from "./look"
import { scroller } from "./scroller"
import { VARIANT_ERROR, defaultVariant } from "./variants"
import type { SectionVariant, VariantBranch } from "./variants"

/**
 * Quotes (`quotes`, satış sitesi planı d): one to twelve words the shop
 * chose to show, each who said it, an optional photo and company mark
 * from the media library (`layout-check`); in columns or a sliding row
 * (the scroller kit). Not the shop's reviews. Needs
 * `storefront.marketing_sections` (`requires.ts`). Mirrors
 * `@qticaret/types`' `QUOTES_LIMITS`, `QUOTES_SETTINGS` and
 * `QUOTES_DEFAULTS`; a unit test keeps them equal.
 */
export const QUOTES_LIMITS = {
  items: { min: 1, max: 12 },
  eyebrow: 60,
  intro: 240,
  text: 420,
  name: 48,
  role: 48,
  company: 48,
  alt: 300,
} as const

export const QUOTES_SETTINGS = {
  columns: ["3", "2"],
  lead: ["on", "off"],
  frame: ["card", "plain"],
} as const satisfies Record<string, readonly [string, ...string[]]>

type Setting = keyof typeof QUOTES_SETTINGS
type Step<S extends Setting> = (typeof QUOTES_SETTINGS)[S][number]

export const QUOTES_DEFAULTS: { readonly [S in Setting]: Step<S> } = {
  columns: "3",
  lead: "on",
  frame: "card",
}

const SETTING_ERROR = { error: "storefront_layout.section_invalid" }

const setting = <S extends Setting>(name: S) => {
  const steps: readonly unknown[] = QUOTES_SETTINGS[name]
  return z
    .custom<Step<S>>((value) => steps.includes(value), SETTING_ERROR)
    .default(QUOTES_DEFAULTS[name])
}

/** What both variants hold, under the same names (switching keeps them). */
const common = {
  ...bodyFields,
  type: z.literal("quotes"),
  title,
  intro: optional(shopText(QUOTES_LIMITS.intro)),
  eyebrow: optional(shopText(QUOTES_LIMITS.eyebrow)),
  items: z
    .array(
      z
        .object({
          text: shopText(QUOTES_LIMITS.text),
          name: text(QUOTES_LIMITS.name),
          role: optional(text(QUOTES_LIMITS.role)),
          company: optional(text(QUOTES_LIMITS.company)),
          photo: optional(image),
          logo: optional(image),
        })
        .strict()
    )
    .min(QUOTES_LIMITS.items.min)
    .max(QUOTES_LIMITS.items.max),
  frame: setting("frame"),
}

/** The quotes in columns, the first large while `lead` is on. */
const grid = z
  .object({
    ...common,
    variant: defaultVariant("quotes"),
    columns: setting("columns"),
    lead: setting("lead"),
  })
  .strict()

/** One row that slides (the scroller kit). */
const carousel = z.object({ ...common, variant: z.literal("carousel"), scroller }).strict()

export const QUOTES_BRANCHES: Readonly<Record<SectionVariant<"quotes">, VariantBranch>> = {
  grid,
  carousel,
}

export const quotes = z.discriminatedUnion("variant", [grid, carousel], VARIANT_ERROR)

export type QuotesSection = z.infer<typeof quotes>

/** Every picture the quotes show: photos and company marks (each from the media library). */
export const quotesImages = (section: QuotesSection): string[] =>
  section.items.flatMap((each) => [each.photo, each.logo].flatMap((one) => (one ? [one.url] : [])))
