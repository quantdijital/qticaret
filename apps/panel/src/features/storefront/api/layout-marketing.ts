import type {
  CompareCellKind,
  CompareSettings,
  LogoGridSettings,
  LogoGridVariant,
  PricingPlansVariant,
  PricingSettings,
  QuotesSettings,
  QuotesVariant,
  ScrollerSettings,
} from "@qticaret/types"
import type {
  BodySectionBase,
  LayoutImage,
  LayoutLink,
} from "@/features/storefront/api/layout-sections"

// The marketing sections of the theme editor's document (satış sitesi planı a–d)

/**
 * Every marketing section's head: an optional title (none: no heading,
 * the storefront names it for screen readers), a short intro and the
 * small upper line. Shown only while `storefront.marketing_sections` is on.
 */
interface MarketingHead extends BodySectionBase {
  title: string | null
  intro: string | null
  eyebrow?: string | null
}

export interface PricingFeature {
  text: string
  /** Not there yet: drawn with "Yakında", never ticked. */
  soon: boolean
}

export interface PricingPlan {
  name: string
  /** The shop's own words ("₺990", "Teklif alın"); nothing is computed. */
  price: string
  period: string | null
  price_yearly: string | null
  period_yearly: string | null
  badge: string | null
  description: string | null
  features: PricingFeature[]
  link: LayoutLink | null
  highlighted: boolean
}

/** One to four plans side by side, with an optional monthly/yearly switch. */
export type PricingPlansSection = MarketingHead & {
  type: "pricing_plans"
  /** The server fills `cards` on reading. */
  variant: PricingPlansVariant
  plans: PricingPlan[]
  toggle_note?: string | null
  footnote?: string | null
} & Partial<PricingSettings>

export interface CompareColumn {
  name: string
  highlighted: boolean
}

export interface CompareCell {
  kind: CompareCellKind
  /** Only for a `text` cell. */
  text: string | null
}

export interface CompareRow {
  label: string
  hint: string | null
  cells: CompareCell[]
}

export interface CompareGroup {
  title: string | null
  rows: CompareRow[]
}

/** A table of two to four columns, its rows in named groups. One drawing, no variant. */
export type CompareTableSection = MarketingHead & {
  type: "compare_table"
  columns: CompareColumn[]
  groups: CompareGroup[]
} & Partial<CompareSettings>

export interface LogoGridItem {
  /** Null only while the shop is choosing one (the save needs it). */
  image: LayoutImage | null
  name: string
  link: LayoutLink | null
}

/** The marks of the shops, brands or partners the shop names, in rows or one sliding row. */
export type LogoGridSection = MarketingHead & {
  type: "logo_grid"
  /** The server fills `grid` on reading. */
  variant: LogoGridVariant
  items: LogoGridItem[]
} & Partial<LogoGridSettings>

export interface QuoteItem {
  text: string
  name: string
  role: string | null
  company: string | null
  photo: LayoutImage | null
  logo: LayoutImage | null
}

/** What customers say, in a grid or the scroller kit's row. */
export type QuotesSection = MarketingHead & {
  type: "quotes"
  /** The server fills `grid` on reading. */
  variant: QuotesVariant
  items: QuoteItem[]
  /** `carousel`: the scroller kit's settings. */
  scroller?: ScrollerSettings
} & Partial<QuotesSettings>

export type MarketingSection =
  PricingPlansSection | CompareTableSection | LogoGridSection | QuotesSection
