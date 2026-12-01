import type { PriceOverride } from "./channel-api"
import type { ListingSettings } from "./listings-api"
import {
  PRICE_ROUNDINGS,
  parseLira,
  previewPrice,
  priceRuleSchema,
  priceRuleValues,
} from "./price-rule"
import type { PriceRounding } from "./price-rule"

/**
 * A listing's own price (T-P4, the Products tab's price window): the
 * channel's rule, a rule of its own (percent, lira, rounding) or a sale
 * price typed by hand. Only the choice is sent; the server works the price
 * out (`lib/marketplaces/stock-price.ts`). A stock buffer of the listing's
 * own, set elsewhere, is kept whatever is chosen here.
 */

export const OVERRIDE_MODES = ["channel", "rule", "fixed"] as const
export type OverrideMode = (typeof OVERRIDE_MODES)[number]

export interface OverrideForm {
  mode: OverrideMode
  percent: string
  fixed: string
  rounding: PriceRounding
  /** Lira, as typed. */
  sale: string
}

/** The server's ceiling for a sale price: 10,000,000 ₺. */
const SALE_MAX = 1_000_000_000

const liraText = (kurus: number) => (kurus / 100).toFixed(2).replace(".", ",").replace(/,00$/, "")

export function overrideFormOf(
  override: PriceOverride | null,
  settings: ListingSettings
): OverrideForm {
  const rule = {
    percent: String(override?.price_percent ?? settings.price_percent ?? 0).replace(".", ","),
    fixed: liraText(override?.price_fixed ?? settings.price_fixed ?? 0),
    rounding:
      PRICE_ROUNDINGS.find((r) => r === (override?.price_rounding ?? settings.price_rounding)) ??
      "none",
  }
  if (override?.sale_price !== undefined) {
    return { mode: "fixed", ...rule, sale: liraText(override.sale_price) }
  }
  const own =
    override?.price_percent !== undefined ||
    override?.price_fixed !== undefined ||
    override?.price_rounding !== undefined
  return { mode: own ? "rule" : "channel", ...rule, sale: "" }
}

const ruleValid = (form: OverrideForm) =>
  priceRuleSchema.pick({ price_percent: true, price_fixed: true, price_rounding: true }).safeParse({
    price_percent: form.percent,
    price_fixed: form.fixed,
    price_rounding: form.rounding,
  }).success

const saleOf = (form: OverrideForm): number | null => {
  const kurus = parseLira(form.sale)
  return kurus !== null && kurus >= 1 && kurus <= SALE_MAX ? kurus : null
}

/** What the form says is wrong, as an i18n key; null when it may be sent. */
export function overrideError(form: OverrideForm): string | null {
  if (form.mode === "rule" && !ruleValid(form)) {
    return "marketplaces.priceOverride.ruleInvalid"
  }
  if (form.mode === "fixed" && saleOf(form) === null) {
    return "marketplaces.priceOverride.saleInvalid"
  }
  return null
}

/** The body's `price_override`: the choice, the listing's own buffer kept; null for none at all. */
export function overrideBody(
  form: OverrideForm,
  previous: PriceOverride | null
): PriceOverride | null {
  const kept: PriceOverride =
    previous?.stock_buffer !== undefined ? { stock_buffer: previous.stock_buffer } : {}
  let body: PriceOverride = kept
  if (form.mode === "rule") {
    body = {
      ...kept,
      price_percent: Number(form.percent.replace(",", ".")),
      price_fixed: parseLira(form.fixed) ?? 0,
      price_rounding: form.rounding,
    }
  } else if (form.mode === "fixed") {
    body = { ...kept, sale_price: saleOf(form) ?? 0 }
  }
  return Object.keys(body).length > 0 ? body : null
}

/**
 * The price the form would make of our price (kuruş), the server's rule
 * run on it as the price rule card's preview does; the price sent is the
 * server's own (`ListingPrice.price`).
 */
export function overridePreview(
  form: OverrideForm,
  base: number | null,
  settings: ListingSettings
): number | null {
  if (form.mode === "fixed") {
    return saleOf(form)
  }
  if (base === null) {
    return null
  }
  if (form.mode === "channel") {
    return previewPrice(base, { ...priceRuleValues(settings), stock_buffer: "0" })
  }
  if (!ruleValid(form)) {
    return null
  }
  return previewPrice(base, {
    price_percent: form.percent,
    price_fixed: form.fixed,
    price_rounding: form.rounding,
    stock_buffer: "0",
  })
}
