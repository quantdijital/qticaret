import type { MenuLinkInput } from "../../lib/storefront/menus"
import type { PricingPlansSection } from "../../lib/storefront/sections/pricing-plans"
import type { CompareTableSection } from "../../lib/storefront/sections/compare-table"
import type { LogoGridSection } from "../../lib/storefront/sections/logo-grid"
import type { QuotesSection } from "../../lib/storefront/sections/quotes"
import type { StoreLayoutImage, StoreLayoutLink } from "./layout-hydrate"

/** What the marketing sections are printed with: the hydrate's own helpers. */
export interface MarketingContext {
  fill: (text: string | null) => string | null
  link: (each: MenuLinkInput | null) => StoreLayoutLink | null
  image: (url: string, alt: string | null) => StoreLayoutImage
}

/** Shop text that is never null in the design stays a string once filled. */
const filled = (at: MarketingContext, text: string) => at.fill(text) ?? text

/** A library picture with what the media library knows of it, the shop's own words kept. */
const pictured = (at: MarketingContext, each: { url: string; alt: string | null } | null) =>
  each ? { ...at.image(each.url, each.alt), alt: each.alt } : null

/**
 * The plans (satış sitesi planı a) as the storefront prints them: the
 * shop's words filled, each plan's button placed (a broken one null, the
 * plan kept), the settings as saved (the section came with them).
 */
export function hydratePricing(section: PricingPlansSection, at: MarketingContext) {
  return {
    id: section.id,
    type: section.type,
    variant: section.variant,
    title: section.title,
    intro: at.fill(section.intro),
    eyebrow: at.fill(section.eyebrow),
    plans: section.plans.map((plan) => ({
      name: plan.name,
      price: plan.price,
      period: at.fill(plan.period),
      price_yearly: plan.price_yearly,
      period_yearly: at.fill(plan.period_yearly),
      badge: at.fill(plan.badge),
      description: at.fill(plan.description),
      features: plan.features.map((each) => ({ text: filled(at, each.text), soon: each.soon })),
      link: at.link(plan.link),
      highlighted: plan.highlighted,
    })),
    toggle_note: at.fill(section.toggle_note),
    footnote: at.fill(section.footnote),
    period_toggle: section.period_toggle,
    period_start: section.period_start,
    glass: section.glass,
    feature_style: section.feature_style,
  }
}

/** The comparison table (satış sitesi planı b): its rows' words filled, the rest as saved. */
export function hydrateCompare(section: CompareTableSection, at: MarketingContext) {
  return {
    id: section.id,
    type: section.type,
    title: section.title,
    intro: at.fill(section.intro),
    eyebrow: at.fill(section.eyebrow),
    columns: section.columns,
    groups: section.groups.map((group) => ({
      title: group.title,
      rows: group.rows.map((row) => ({
        label: filled(at, row.label),
        hint: at.fill(row.hint),
        cells: row.cells,
      })),
    })),
    sticky_head: section.sticky_head,
    rows_style: section.rows_style,
  }
}

/** The logo wall (satış sitesi planı c): each mark with its sizes, its link placed (a broken one null). */
export function hydrateLogos(section: LogoGridSection, at: MarketingContext) {
  return {
    id: section.id,
    type: section.type,
    variant: section.variant,
    title: section.title,
    intro: at.fill(section.intro),
    eyebrow: at.fill(section.eyebrow),
    items: section.items.map((each) => ({
      image: pictured(at, each.image),
      name: each.name,
      link: at.link(each.link),
    })),
    columns: section.columns,
    columns_mobile: section.columns_mobile,
    size: section.size,
    grayscale: section.grayscale,
    tiles: section.tiles,
    speed: section.speed,
  }
}

/** The quotes (satış sitesi planı d): their words filled, photos and marks with their sizes. */
export function hydrateQuotes(section: QuotesSection, at: MarketingContext) {
  const printed = {
    id: section.id,
    type: section.type,
    variant: section.variant,
    title: section.title,
    intro: at.fill(section.intro),
    eyebrow: at.fill(section.eyebrow),
    items: section.items.map((each) => ({
      text: filled(at, each.text),
      name: each.name,
      role: each.role,
      company: each.company,
      photo: pictured(at, each.photo),
      logo: pictured(at, each.logo),
    })),
    frame: section.frame,
  }
  return section.variant === "carousel"
    ? { ...printed, scroller: section.scroller }
    : { ...printed, columns: section.columns, lead: section.lead }
}
