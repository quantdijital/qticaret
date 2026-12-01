import {
  COMPARE_DEFAULTS,
  LOGO_GRID_DEFAULTS,
  PRICING_DEFAULTS,
  QUOTES_DEFAULTS,
  defaultVariant,
} from "@qticaret/types"
import type { MarketingSection, PricingPlan } from "@/features/storefront/api/layout"

interface Base {
  id: string
  visible: boolean
  starts_at: null
  ends_at: null
}

const plan = (highlighted: boolean): PricingPlan => ({
  name: "",
  price: "",
  period: null,
  price_yearly: null,
  period_yearly: null,
  badge: null,
  description: null,
  features: [],
  link: null,
  highlighted,
})

/**
 * A marketing section as the chooser adds it (satış sitesi planı a–d):
 * its rows ready to write, empty (the form names each required word) and
 * its settings at their defaults. Three plans, the middle one
 * highlighted; a two-column table with one row; six marks; three quotes.
 */
export function newMarketingSection(type: MarketingSection["type"], base: Base): MarketingSection {
  const head = { ...base, title: null, intro: null }
  switch (type) {
    case "pricing_plans":
      return {
        ...head,
        type,
        variant: defaultVariant(type),
        plans: [plan(false), plan(true), plan(false)],
        ...PRICING_DEFAULTS,
      }
    case "compare_table":
      return {
        ...head,
        type,
        columns: [
          { name: "", highlighted: true },
          { name: "", highlighted: false },
        ],
        groups: [
          {
            title: null,
            rows: [
              {
                label: "",
                hint: null,
                cells: [
                  { kind: "yes", text: null },
                  { kind: "no", text: null },
                ],
              },
            ],
          },
        ],
        ...COMPARE_DEFAULTS,
      }
    case "logo_grid":
      return {
        ...head,
        type,
        variant: defaultVariant(type),
        items: [0, 1, 2, 3, 4, 5].map(() => ({ image: null, name: "", link: null })),
        ...LOGO_GRID_DEFAULTS,
      }
    case "quotes":
      return {
        ...head,
        type,
        variant: defaultVariant(type),
        items: [0, 1, 2].map(() => ({
          text: "",
          name: "",
          role: null,
          company: null,
          photo: null,
          logo: null,
        })),
        ...QUOTES_DEFAULTS,
      }
  }
}
