import { z } from "@medusajs/framework/zod"
import { optional, shopText, text, title } from "../layout-fields"
import { storefrontLink } from "../menus"
import { bodyFields } from "./look"
import { VARIANT_ERROR, defaultVariant } from "./variants"
import type { SectionVariant, VariantBranch } from "./variants"

/**
 * The plans and prices (`pricing_plans`, satış sitesi planı a): one to
 * four plans, each its name, the shop's own price words (never computed:
 * the section sells nothing), its features (a feature not there yet marked
 * `soon`, "Yakında") and one button; at most one highlighted. Needs
 * `storefront.marketing_sections` (`requires.ts`). Mirrors
 * `@qticaret/types`' `PRICING_LIMITS`, `PRICING_SETTINGS` and
 * `PRICING_DEFAULTS` (the backend reads no runtime value from that
 * package); a unit test keeps them equal.
 */
export const PRICING_LIMITS = {
  plans: { min: 1, max: 4 },
  features: { max: 12 },
  eyebrow: 60,
  intro: 240,
  name: 40,
  price: 24,
  period: 24,
  badge: 24,
  description: 140,
  feature: 90,
  note: 80,
  toggle_note: 32,
  footnote: 240,
} as const

export const PRICING_SETTINGS = {
  period_toggle: ["off", "on"],
  period_start: ["monthly", "yearly"],
  glass: ["off", "on"],
  feature_style: ["check", "lines"],
} as const satisfies Record<string, readonly [string, ...string[]]>

type Setting = keyof typeof PRICING_SETTINGS
type Step<S extends Setting> = (typeof PRICING_SETTINGS)[S][number]

export const PRICING_DEFAULTS: { readonly [S in Setting]: Step<S> } = {
  period_toggle: "off",
  period_start: "monthly",
  glass: "off",
  feature_style: "check",
}

const SETTING_ERROR = { error: "storefront_layout.section_invalid" }

/** A step off the list is a stale or forged editor (a custom check: Medusa's answer drops an enum's key). */
const setting = <S extends Setting>(name: S) => {
  const steps: readonly unknown[] = PRICING_SETTINGS[name]
  return z
    .custom<Step<S>>((value) => steps.includes(value), SETTING_ERROR)
    .default(PRICING_DEFAULTS[name])
}

const plan = z
  .object({
    name: text(PRICING_LIMITS.name),
    price: text(PRICING_LIMITS.price),
    period: optional(shopText(PRICING_LIMITS.period)),
    price_yearly: optional(text(PRICING_LIMITS.price)),
    period_yearly: optional(shopText(PRICING_LIMITS.period)),
    badge: optional(shopText(PRICING_LIMITS.badge)),
    description: optional(shopText(PRICING_LIMITS.description)),
    features: z
      .array(
        z
          .object({ text: shopText(PRICING_LIMITS.feature), soon: z.boolean().default(false) })
          .strict()
      )
      .max(PRICING_LIMITS.features.max)
      .default([]),
    link: optional(storefrontLink),
    highlighted: z.boolean().default(false),
  })
  .strict()

/** What both variants hold, under the same names (switching keeps them). */
const common = {
  ...bodyFields,
  type: z.literal("pricing_plans"),
  title,
  intro: optional(shopText(PRICING_LIMITS.intro)),
  eyebrow: optional(shopText(PRICING_LIMITS.eyebrow)),
  plans: z
    .array(plan)
    .min(PRICING_LIMITS.plans.min)
    .max(PRICING_LIMITS.plans.max)
    // One plan stands out at most: two highlighted is a stale or forged editor
    .refine((plans) => plans.filter((each) => each.highlighted).length <= 1, {
      message: "storefront_layout.section_invalid",
    }),
  toggle_note: optional(shopText(PRICING_LIMITS.toggle_note)),
  footnote: optional(shopText(PRICING_LIMITS.footnote)),
  period_toggle: setting("period_toggle"),
  period_start: setting("period_start"),
  glass: setting("glass"),
  feature_style: setting("feature_style"),
}

/** Each plan its own card, the highlighted one on the stage. */
const cards = z.object({ ...common, variant: defaultVariant("pricing_plans") }).strict()

/** The plans side by side in one frame split by hairlines. */
const columns = z.object({ ...common, variant: z.literal("columns") }).strict()

export const PRICING_BRANCHES: Readonly<Record<SectionVariant<"pricing_plans">, VariantBranch>> = {
  cards,
  columns,
}

export const pricingPlans = z.discriminatedUnion("variant", [cards, columns], VARIANT_ERROR)

export type PricingPlansSection = z.infer<typeof pricingPlans>
