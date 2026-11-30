import type { PriceRounding } from "../../modules/platform-settings/sections/international"
import { convertPrice } from "./price"

/** The price rule that keys a run's kept prices; a locked cart's pricing context carries it. */
export const RUN_RULE = "exchange_run_id"

/** A price row as `product_variant.price_set.prices` answers it. */
export interface PriceRow {
  id: string
  amount: number | string | null
  currency_code: string | null
  rules_count?: number | null
  price_list_id?: string | null
  min_quantity?: number | string | null
  max_quantity?: number | string | null
}

export interface VariantPrices {
  id: string
  price_set?: { id: string; prices?: (PriceRow | null)[] | null } | null
}

/** One variant's new price in the international currency, and the base price it replaces. */
export interface PlannedPrice {
  variant_id: string
  price_set_id: string
  amount: number
  /** The base price this one overwrites; null when the variant had none in that currency. */
  previous: { id: string; amount: number } | null
}

export interface ConversionTerms {
  currency: string
  rate: string
  margin_percent: number
  rounding: PriceRounding
}

/** A plain price: no price list, no rule, no quantity tier. */
const isBase = (price: PriceRow): boolean =>
  !price.price_list_id &&
  !price.rules_count &&
  (price.min_quantity === null || price.min_quantity === undefined) &&
  (price.max_quantity === null || price.max_quantity === undefined)

/**
 * The international prices a run writes (docs/24 §3 D1-2): each variant's
 * base lira price converted. A variant without a lira price, or whose
 * conversion fails (a zero price), is left out: never priced at nothing.
 * Lira sale prices (price lists) are not converted; D2 brings them.
 *
 * A variant with a hand-set price in the currency (`manual`, docs/24 §3
 * D2-1) takes that amount instead of the conversion, lira price or not:
 * the run writes it as the base and the kept price, never the rate's.
 */
export function plannedPrices(
  variants: readonly VariantPrices[],
  terms: ConversionTerms,
  manual: ReadonlyMap<string, number> = new Map()
): { planned: PlannedPrice[]; skipped: string[] } {
  const planned: PlannedPrice[] = []
  const skipped: string[] = []
  for (const variant of variants) {
    const priceSet = variant.price_set
    const prices = (priceSet?.prices ?? []).filter((row): row is PriceRow => !!row && isBase(row))
    const set = manual.get(variant.id)
    const amount = priceSet ? (set ?? convertedOrNull(prices, terms)) : null
    if (!priceSet || amount === null) {
      skipped.push(variant.id)
      continue
    }
    const current = prices.find((row) => row.currency_code === terms.currency)
    planned.push({
      variant_id: variant.id,
      price_set_id: priceSet.id,
      amount,
      previous:
        current && current.amount !== null
          ? { id: current.id, amount: Number(current.amount) }
          : null,
    })
  }
  return { planned, skipped }
}

/** The base lira price converted; null without one, or when it converts to nothing. */
export function convertedOrNull(
  prices: readonly PriceRow[],
  terms: ConversionTerms
): number | null {
  const lira = prices.find((row) => isBase(row) && row.currency_code === "try")
  if (lira?.amount === null || lira?.amount === undefined) {
    return null
  }
  try {
    return convertPrice(lira.amount, terms.rate, terms.margin_percent, terms.rounding)
  } catch {
    return null
  }
}

/** A day's move past this is taken for a bad sheet: the last rate stays and the shop is told. */
export const MAX_DAILY_MOVE_PERCENT = 20

/** Whether a new rate moved too far from the last one to be trusted unseen. */
export function suspiciousMove(previous: string | null, next: string): boolean {
  if (previous === null) {
    return false
  }
  const before = Number(previous)
  const after = Number(next)
  if (!(before > 0) || !(after > 0)) {
    return true
  }
  return (Math.abs(after - before) / before) * 100 > MAX_DAILY_MOVE_PERCENT
}
