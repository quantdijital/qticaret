import {
  COMPARE_DEFAULTS,
  COMPARE_SETTINGS,
  LOGO_GRID_DEFAULTS,
  LOGO_GRID_SETTINGS,
  PRICING_DEFAULTS,
  PRICING_SETTINGS,
  QUOTES_DEFAULTS,
  QUOTES_SETTINGS,
  compareSettingsOf,
  logoGridSettingsOf,
  pricingSettingsOf,
  quotesSettingsOf,
} from "@qticaret/types"
import type { MarketingSection } from "@/features/storefront/api/layout"
import type { RegistryField } from "./field-registry"

/**
 * The marketing sections' settings (satış sitesi planı a–d) as their
 * "Diziliş" shows them and the settings search finds them
 * (docs/tema/bilesen-standardi §5.5): one list, so the form and the
 * search never disagree. A setting only one variant draws is listed only
 * there (the logo wall's speed while it slides, its columns while it is
 * a grid; the quotes' columns and lead on the grid); the plans' starting
 * period only while the switch is on.
 */

export type MarketingField =
  | "pricing_toggle"
  | "pricing_start"
  | "pricing_glass"
  | "pricing_features"
  | "compare_sticky"
  | "compare_rows"
  | "logos_columns"
  | "logos_columns_mobile"
  | "logos_size"
  | "logos_grayscale"
  | "logos_tiles"
  | "logos_speed"
  | "quotes_columns"
  | "quotes_lead"
  | "quotes_frame"

/** One setting as shown: its contract name, its field, its steps, its value and default. */
export interface MarketingSetting {
  name: string
  field: MarketingField
  steps: readonly string[]
  value: string
  fallback: string
}

/** Each type's words under `storefront.editor.<key>`. */
export const MARKETING_KEYS = {
  pricing_plans: "pricingPlans",
  compare_table: "compareTable",
  logo_grid: "logoGrid",
  quotes: "quotes",
} as const satisfies Record<MarketingSection["type"], string>

const setting = <S extends Record<string, readonly string[]>>(
  settings: S,
  values: { [K in keyof S]: string },
  defaults: { [K in keyof S]: string },
  name: keyof S & string,
  field: MarketingField
): MarketingSetting => ({
  name,
  field,
  steps: settings[name] ?? [],
  value: values[name],
  fallback: defaults[name],
})

export function marketingSettings(section: MarketingSection): MarketingSetting[] {
  switch (section.type) {
    case "pricing_plans": {
      const values = pricingSettingsOf(section)
      const one = (name: keyof typeof PRICING_SETTINGS, field: MarketingField) =>
        setting(PRICING_SETTINGS, values, PRICING_DEFAULTS, name, field)
      return [
        one("period_toggle", "pricing_toggle"),
        ...(values.period_toggle === "on" ? [one("period_start", "pricing_start")] : []),
        one("glass", "pricing_glass"),
        one("feature_style", "pricing_features"),
      ]
    }
    case "compare_table": {
      const values = compareSettingsOf(section)
      return [
        setting(COMPARE_SETTINGS, values, COMPARE_DEFAULTS, "sticky_head", "compare_sticky"),
        setting(COMPARE_SETTINGS, values, COMPARE_DEFAULTS, "rows_style", "compare_rows"),
      ]
    }
    case "logo_grid": {
      const values = logoGridSettingsOf(section)
      const one = (name: keyof typeof LOGO_GRID_SETTINGS, field: MarketingField) =>
        setting(LOGO_GRID_SETTINGS, values, LOGO_GRID_DEFAULTS, name, field)
      const sliding = section.variant === "marquee"
      return [
        ...(sliding
          ? [one("speed", "logos_speed")]
          : [one("columns", "logos_columns"), one("columns_mobile", "logos_columns_mobile")]),
        one("size", "logos_size"),
        one("tiles", "logos_tiles"),
        one("grayscale", "logos_grayscale"),
      ]
    }
    case "quotes": {
      const values = quotesSettingsOf(section)
      const one = (name: keyof typeof QUOTES_SETTINGS, field: MarketingField) =>
        setting(QUOTES_SETTINGS, values, QUOTES_DEFAULTS, name, field)
      return [
        ...(section.variant === "grid"
          ? [one("columns", "quotes_columns"), one("lead", "quotes_lead")]
          : []),
        one("frame", "quotes_frame"),
      ]
    }
  }
}

/** The settings search's entries for them, in "Diziliş" (`marketing-groups.tsx`). */
export function marketingFields(
  section: MarketingSection,
  target: (sectionId: string, field: MarketingField) => string
): RegistryField[] {
  const key = `storefront.editor.${MARKETING_KEYS[section.type]}`
  return marketingSettings(section).map(({ name, field, steps }) => ({
    key: field,
    group: "layout",
    label: `${key}.${name}.label`,
    term: `${key}.${name}.term`,
    options: steps.map((step) => `${key}.${name}.${step}`),
    target: target(section.id, field),
  }))
}
