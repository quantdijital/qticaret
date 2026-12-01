import { describe, expect, it } from "vitest"
import { CONTENT_PAGE_SECTION_TYPES } from "../store/section-pages.js"
import { CAPABILITY_GROUPS, capabilityOf, storefrontFlagOn } from "../store/section-requires.js"
import { SECTION_VARIANTS, variantOf } from "../store/section-variants.js"
import { PRICING_DEFAULTS, pricingHasToggle, pricingSettingsOf } from "../store/section-pricing.js"
import { COMPARE_DEFAULTS, compareCellOf, compareSettingsOf } from "../store/section-compare.js"
import { LOGO_GRID_DEFAULTS, logoGridSettingsOf } from "../store/section-logos.js"
import { QUOTES_DEFAULTS, quotesSettingsOf } from "../store/section-quotes.js"

const TYPES = ["pricing_plans", "compare_table", "logo_grid", "quotes"] as const

const plan = (more: Record<string, unknown> = {}) => ({
  name: "Mağaza",
  price: "2.490 ₺",
  period: "/ay",
  price_yearly: null,
  period_yearly: null,
  badge: null,
  description: null,
  features: [],
  link: null,
  highlighted: false,
  ...more,
})

describe("the marketing sections (satış sitesi planı a–d)", () => {
  it("needs the marketing sections' flag for each, read as the storefront's field", () => {
    expect(CAPABILITY_GROUPS.marketing).toEqual({
      flag: "storefront.marketing_sections",
      feature: "marketing_sections",
      label: "storefront.editor.capabilities.marketing",
    })
    for (const type of TYPES) {
      expect(capabilityOf(type)).toBe("marketing")
      expect(CONTENT_PAGE_SECTION_TYPES).toContain(type)
    }
    expect(storefrontFlagOn({ marketing_sections: true })("storefront.marketing_sections")).toBe(
      true
    )
    expect(storefrontFlagOn({ booking: true })("storefront.marketing_sections")).toBe(false)
  })

  it("lists each variant with today's drawing first; compare_table has none", () => {
    expect(SECTION_VARIANTS.pricing_plans).toEqual(["cards", "columns"])
    expect(SECTION_VARIANTS.logo_grid).toEqual(["grid", "marquee"])
    expect(SECTION_VARIANTS.quotes).toEqual(["grid", "carousel"])
    expect(Object.hasOwn(SECTION_VARIANTS, "compare_table")).toBe(false)
    expect(variantOf("quotes", "slides")).toBe("grid")
  })

  it("reads a missing or unknown setting as its default", () => {
    expect(pricingSettingsOf({})).toEqual(PRICING_DEFAULTS)
    expect(pricingSettingsOf({ glass: "on", period_toggle: "maybe" })).toEqual({
      ...PRICING_DEFAULTS,
      glass: "on",
    })
    expect(compareSettingsOf({ sticky_head: "off" })).toEqual({
      ...COMPARE_DEFAULTS,
      sticky_head: "off",
    })
    expect(logoGridSettingsOf({ columns: 7 })).toEqual(LOGO_GRID_DEFAULTS)
    expect(quotesSettingsOf({ lead: "off" })).toEqual({ ...QUOTES_DEFAULTS, lead: "off" })
  })

  it("draws the period switch only while on and some plan has a yearly price", () => {
    const yearly = plan({ price_yearly: "1.990 ₺" })
    expect(pricingHasToggle({ plans: [yearly] })).toBe(false)
    expect(pricingHasToggle({ plans: [plan()], period_toggle: "on" })).toBe(false)
    expect(pricingHasToggle({ plans: [plan(), yearly], period_toggle: "on" })).toBe(true)
  })

  it("reads an unknown cell or a text cell without words as a dash", () => {
    expect(compareCellOf({ kind: "yes", text: "x" })).toEqual({ kind: "yes", text: null })
    expect(compareCellOf({ kind: "text", text: "5 kullanıcı" })).toEqual({
      kind: "text",
      text: "5 kullanıcı",
    })
    expect(compareCellOf({ kind: "text", text: null })).toEqual({ kind: "no", text: null })
    expect(compareCellOf(undefined)).toEqual({ kind: "no", text: null })
  })
})
