import type {
  CompareCellKind,
  LogoGridSettings,
  LogoGridVariant,
  PricingPlansVariant,
  QuotesSettings,
  QuotesVariant,
  ScrollerSettings,
} from "@qticaret/types"
import type { HeadLinesView } from "./hand-note-views"
import type { ImageView, LinkView } from "./views"

/**
 * The marketing sections as a theme draws them (satış sitesi planı a–d):
 * the plans, the comparison table, the logo wall and the quotes. Shown
 * only while the shop's `storefront.marketing_sections` is on; the
 * storefront worded everything (the shop's words, else its own) and left
 * out a section with nothing to show. A theme without one of these types
 * draws nothing for it.
 *
 * Each has a `title` (null: no heading) and a `label`, its name for a
 * screen reader when it has none.
 */
interface MarketingHead extends HeadLinesView {
  id: string
  title: string | null
  label: string
  intro: string | null
}

/** One line of a plan; `soon`: drawn with the "Yakında" badge, never ticked. */
export interface PricingFeatureView {
  text: string
  soon: boolean
}

export interface PricingPlanView {
  name: string
  price: string
  period: string | null
  /** The yearly price the switch shows; null: the plan has one price. */
  priceYearly: string | null
  periodYearly: string | null
  badge: string | null
  description: string | null
  features: PricingFeatureView[]
  link: LinkView | null
  highlighted: boolean
}

/** The monthly/yearly switch's words, and which it starts on. */
export interface PricingToggleView {
  label: string
  monthly: string
  yearly: string
  /** A small note beside "Yıllık" ("2 ay bizden"); null: none. */
  note: string | null
  start: "monthly" | "yearly"
}

export interface PricingPlansSectionView extends MarketingHead {
  type: "pricing_plans"
  variant: PricingPlansVariant
  plans: PricingPlanView[]
  /** Drawn only while on and some plan has a yearly price; else null. */
  toggle: PricingToggleView | null
  footnote: string | null
  /** The highlighted card as frosted glass (solid where the browser cannot). */
  glass: boolean
  featureStyle: "check" | "lines"
  /** "Yakında"; "öne çıkan" for a screen reader on the highlighted plan. */
  words: { soon: string; highlighted: string }
}

export interface CompareCellView {
  kind: CompareCellKind
  text: string | null
}

export interface CompareTableSectionView extends MarketingHead {
  type: "compare_table"
  columns: { name: string; highlighted: boolean }[]
  groups: {
    title: string | null
    rows: { label: string; hint: string | null; cells: CompareCellView[] }[]
  }[]
  sticky: boolean
  stripes: boolean
  /** The cells' words for a screen reader, the badge's and the first column's head. */
  words: { yes: string; no: string; soon: string; feature: string; scroll: string }
}

export interface LogoItemView {
  image: ImageView
  name: string
  link: LinkView | null
}

export interface LogoGridSectionView extends MarketingHead, LogoGridSettings {
  type: "logo_grid"
  variant: LogoGridVariant
  items: LogoItemView[]
  /** The sliding row's pause button. */
  words: { pause: string; play: string }
}

export interface QuoteView {
  text: string
  name: string
  role: string | null
  company: string | null
  photo: ImageView | null
  logo: ImageView | null
  /** The name's first letters, drawn where there is no photo. */
  initials: string
}

export interface QuotesSectionView extends MarketingHead, QuotesSettings {
  type: "quotes"
  variant: QuotesVariant
  items: QuoteView[]
  /** The carousel's kit; null on a grid. */
  scroller: ScrollerSettings | null
  /** The scroller kit's words. */
  words: {
    previous: string
    next: string
    play: string
    pause: string
    page: string
    pages: string
  }
}
