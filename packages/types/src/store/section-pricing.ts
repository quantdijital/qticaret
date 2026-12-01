/**
 * The plans and prices (`pricing_plans`, satış sitesi planı a): an optional
 * line over the heading, a title and an intro over one to four plans, each
 * its name, price, the period it is paid for, an optional badge and short
 * line, its features (each may be marked "Yakında": a feature not there
 * yet is never claimed) and one button; at most one plan highlighted. A
 * second price per plan (`price_yearly`) turns on a monthly/yearly switch
 * while `period_toggle` is on. Prices are the shop's own words ("1.990 ₺"),
 * never computed: the section sells nothing. Sector-free: a service's
 * packages, a course's tiers, a subscription box. Flagged
 * (`storefront.marketing_sections`, `section-requires.ts`).
 *
 * Variants (`SECTION_VARIANTS.pricing_plans`): `cards`, each plan its own
 * card, the highlighted one lifted on the stage; `columns`, the plans side
 * by side in one frame split by hairlines. The contract's list: a new
 * setting goes here first, then into the backend's mirror
 * (`lib/storefront/sections/pricing-plans.ts`, a test keeps them equal),
 * then into the themes. The panel's Turkish names are
 * `storefront.editor.pricingPlans.<setting>.*`.
 *
 * Imports nothing at run time (the storefront takes it from the
 * `@qticaret/types/section-pricing` subpath).
 */
import type { StoreLayoutLink } from "./layout.js"
import type { PricingPlansVariant } from "./section-variants.js"

/** How many plans and features, and each text's longest. */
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
  /** The monthly/yearly switch over the plans (`on`), drawn only while a plan has a yearly price. */
  period_toggle: ["off", "on"],
  /** Which price the switch shows first. */
  period_start: ["monthly", "yearly"],
  /** The highlighted plan's card: solid (`off`) or frosted glass over the section's ground (`on`), solid where the browser cannot. */
  glass: ["off", "on"],
  /** The features as a ticked list (`check`) or plain lines split by hairlines (`lines`). */
  feature_style: ["check", "lines"],
} as const satisfies Record<string, readonly [string, ...string[]]>

export type PricingSetting = keyof typeof PRICING_SETTINGS
export type PricingStep<S extends PricingSetting> = (typeof PRICING_SETTINGS)[S][number]

/** A new section's settings, and what one without them reads as. */
export const PRICING_DEFAULTS: { readonly [S in PricingSetting]: PricingStep<S> } = {
  period_toggle: "off",
  period_start: "monthly",
  glass: "off",
  feature_style: "check",
}

export const PRICING_SETTING_NAMES = Object.keys(PRICING_SETTINGS) as PricingSetting[]

export type PricingSettings = { [S in PricingSetting]: PricingStep<S> }

/** Every setting as a reader takes it: one missing or off this build's list reads as its default. */
export function pricingSettingsOf(
  section: Partial<Record<PricingSetting, unknown>>
): PricingSettings {
  const settings: Partial<Record<PricingSetting, string>> = {}
  for (const name of PRICING_SETTING_NAMES) {
    const steps: readonly unknown[] = PRICING_SETTINGS[name]
    settings[name] = steps.includes(section[name])
      ? (section[name] as string)
      : PRICING_DEFAULTS[name]
  }
  return settings as PricingSettings
}

/** One line of a plan: what it holds; `soon` marks one not there yet ("Yakında"). */
export interface StorePricingFeature {
  text: string
  soon: boolean
}

/** One plan as the store API prints it, the shop's words filled. */
export interface StorePricingPlan {
  name: string
  /** The price as the shop writes it ("1.990 ₺", "Teklif al"); the monthly one while a yearly is set. */
  price: string
  /** What the price is paid for ("/ay", "aylık, KDV hariç"); null: none. */
  period: string | null
  /** The yearly price shown by the switch; null: the plan has one price. */
  price_yearly: string | null
  period_yearly: string | null
  /** A short badge over the name ("En çok seçilen"); null: none. */
  badge: string | null
  /** One short line under the name: who it is for; null: none. */
  description: string | null
  features: StorePricingFeature[]
  /** The plan's button; null (or a broken one): none. */
  link: StoreLayoutLink | null
  highlighted: boolean
}

/** The plans in `GET /store/storefront-layout`. */
export type StorePricingPlansSection = {
  id: string
  type: "pricing_plans"
  /** Absent: `cards`. */
  variant?: PricingPlansVariant
  /** None: no heading (named for screen readers by the storefront). */
  title: string | null
  intro: string | null
  eyebrow?: string | null
  plans: StorePricingPlan[]
  /** The switch's small note beside "Yıllık" ("2 ay bizden"); null: none. */
  toggle_note?: string | null
  /** A line under the plans: taxes, what is extra ("Fiyatlara KDV dahil değildir."); null: none. */
  footnote?: string | null
} & Partial<PricingSettings>

/** Whether the switch is drawn: on, and some plan has a yearly price. */
export const pricingHasToggle = (
  section: Pick<StorePricingPlansSection, "plans"> & Partial<PricingSettings>
): boolean =>
  pricingSettingsOf(section).period_toggle === "on" &&
  section.plans.some((plan) => plan.price_yearly !== null)
