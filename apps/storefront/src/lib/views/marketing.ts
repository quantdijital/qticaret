import type {
  StoreCompareTableSection,
  StoreLogoGridSection,
  StorePricingPlansSection,
  StoreQuotesSection,
} from "@qticaret/types"
import { compareCellOf, compareSettingsOf } from "@qticaret/types/section-compare"
import { logoGridSettingsOf } from "@qticaret/types/section-logos"
import { pricingHasToggle, pricingSettingsOf } from "@qticaret/types/section-pricing"
import { quotesSettingsOf } from "@qticaret/types/section-quotes"
import { scrollerSettingsOf } from "@qticaret/types/section-scroller"
import { variantOf } from "@qticaret/types/section-variants"
import type {
  CompareTableSectionView,
  LogoGridSectionView,
  PricingPlansSectionView,
  QuotesSectionView,
  Translate,
} from "@qticaret/ui"
import { layoutImage, layoutLink } from "./layout"

/**
 * The marketing sections (satış sitesi planı a–d) as a theme draws them:
 * the shop's words as the backend filled them, the storefront's own for a
 * screen reader's names, the switch and the badges; settings read
 * forgivingly (an unknown step as its default). A section with nothing to
 * show is left out (none of them has a fallback list).
 */

/** The plans: their switch only while on and some plan has a yearly price. */
export function pricingView(
  section: StorePricingPlansSection,
  t: Translate
): PricingPlansSectionView | null {
  if (section.plans.length === 0) {
    return null
  }
  const settings = pricingSettingsOf(section)
  return {
    id: section.id,
    type: "pricing_plans",
    variant: variantOf("pricing_plans", section.variant),
    title: section.title,
    label: t("marketing.pricing_label"),
    intro: section.intro,
    plans: section.plans.map((plan) => ({
      name: plan.name,
      price: plan.price,
      period: plan.period,
      priceYearly: plan.price_yearly,
      periodYearly: plan.period_yearly,
      badge: plan.badge,
      description: plan.description,
      features: plan.features.map((each) => ({ text: each.text, soon: each.soon })),
      link: layoutLink(plan.link, t),
      highlighted: plan.highlighted,
    })),
    toggle: pricingHasToggle(section)
      ? {
          label: t("marketing.period_label"),
          monthly: t("marketing.monthly"),
          yearly: t("marketing.yearly"),
          note: section.toggle_note ?? null,
          start: settings.period_start,
        }
      : null,
    footnote: section.footnote ?? null,
    glass: settings.glass === "on",
    featureStyle: settings.feature_style,
    words: {
      soon: t("marketing.soon"),
      highlighted: t("marketing.highlighted"),
    },
  }
}

/** The comparison table: every row a cell per column (a missing one a dash). */
export function compareView(
  section: StoreCompareTableSection,
  t: Translate
): CompareTableSectionView | null {
  const groups = section.groups.filter((group) => group.rows.length > 0)
  if (section.columns.length === 0 || groups.length === 0) {
    return null
  }
  const settings = compareSettingsOf(section)
  return {
    id: section.id,
    type: "compare_table",
    title: section.title,
    label: t("marketing.compare_label"),
    intro: section.intro,
    columns: section.columns.map((column) => ({
      name: column.name,
      highlighted: column.highlighted,
    })),
    groups: groups.map((group) => ({
      title: group.title,
      rows: group.rows.map((row) => ({
        label: row.label,
        hint: row.hint,
        cells: section.columns.map((_, at) => compareCellOf(row.cells[at])),
      })),
    })),
    sticky: settings.sticky_head === "on",
    stripes: settings.rows_style === "stripes",
    words: {
      yes: t("marketing.cell_yes"),
      no: t("marketing.cell_no"),
      soon: t("marketing.soon"),
      feature: t("marketing.feature"),
      scroll: t("marketing.compare_scroll"),
    },
  }
}

/** The logo wall: each mark's words are its name. */
export function logosView(section: StoreLogoGridSection, t: Translate): LogoGridSectionView | null {
  if (section.items.length === 0) {
    return null
  }
  return {
    id: section.id,
    type: "logo_grid",
    variant: variantOf("logo_grid", section.variant),
    title: section.title,
    label: t("marketing.logos_label"),
    intro: section.intro,
    items: section.items.map((item) => ({
      image: { ...layoutImage(item.image, item.name), alt: item.name },
      name: item.name,
      link: layoutLink(item.link, t),
    })),
    ...logoGridSettingsOf(section),
    words: { pause: t("marketing.logos_pause"), play: t("marketing.logos_play") },
  }
}

/** A name's first letters, drawn where a quote has no photo ("Ayşe Yılmaz" → "AY"). */
export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toLocaleUpperCase("tr"))
    .join("")

/** The quotes: a grid's columns and lead, a carousel's scroller kit. */
export function quotesView(section: StoreQuotesSection, t: Translate): QuotesSectionView | null {
  if (section.items.length === 0) {
    return null
  }
  const variant = variantOf("quotes", section.variant)
  return {
    id: section.id,
    type: "quotes",
    variant,
    title: section.title,
    label: t("marketing.quotes_label"),
    intro: section.intro,
    items: section.items.map((item) => ({
      text: item.text,
      name: item.name,
      role: item.role,
      company: item.company,
      // The person is named beside the photo: the picture says nothing more
      photo: item.photo ? { ...layoutImage(item.photo, ""), alt: "" } : null,
      logo: item.logo ? layoutImage(item.logo, item.company ?? "") : null,
      initials: initialsOf(item.name),
    })),
    ...quotesSettingsOf(section),
    scroller: variant === "carousel" ? scrollerSettingsOf(section.scroller) : null,
    words: {
      previous: t("scroller.previous"),
      next: t("scroller.next"),
      play: t("scroller.play"),
      pause: t("scroller.pause"),
      page: t("scroller.page", { n: "{n}" }),
      pages: t("scroller.pages"),
    },
  }
}
