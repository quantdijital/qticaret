import type { MedusaContainer } from "@medusajs/framework/types"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { chunksOf } from "../../../lib/catalog"
import { PRICE_HISTORY_MODULE } from "../../../modules/price-history"
import type PriceHistoryModuleService from "../../../modules/price-history/service"
import type {
  LastPrice,
  PriceRecordInput,
  PriceRecordReason,
} from "../../../modules/price-history/service"
import { samePrice } from "../../../modules/price-history/same-price"
import { pricedCurrencies, sellingPrices } from "../selling-prices"
import type { VariantPrice } from "../selling-prices"

export interface RecordSellingPricesInput {
  variant_ids: string[]
  reason: PriceRecordReason
  /** When the prices began, if not now (a price list's start or end, ISO). */
  recorded_at?: string
}

// Variants priced per query
const VARIANT_CHUNK = 100

type Resolver = Pick<MedusaContainer, "resolve">

/**
 * The rows to append in one currency: each variant's selling price where
 * it differs from the last one recorded in that currency (amount, regular
 * price or the list that gave it, compared to the kuruş or cent). A price
 * that moved and came back records again; one that did not move records
 * nothing, so a daily rate run whose rounding lands on yesterday's price
 * adds no row (docs/24 §3 D2-2).
 */
export function changedRows(
  last: readonly LastPrice[],
  prices: readonly VariantPrice[],
  currency: string,
  reason: PriceRecordReason,
  recordedAt?: Date
): PriceRecordInput[] {
  const known = new Map(
    last.filter((row) => row.currency_code === currency).map((row) => [row.variant_id, row])
  )
  return prices.flatMap((variant) => {
    const price = variant.calculated_price
    const amount = price?.calculated_amount
    if (amount === null || amount === undefined) {
      // No price in this currency: nothing a shopper could pay to record
      return []
    }
    const original = price?.original_amount ?? amount
    const listId = price?.calculated_price?.price_list_id ?? null
    const same = samePrice(known.get(variant.id), {
      amount,
      original_amount: original,
      price_list_id: listId,
    })
    return same
      ? []
      : [
          {
            variant_id: variant.id,
            currency_code: currency,
            amount,
            original_amount: original,
            price_list_id: listId,
            reason,
            ...(recordedAt ? { recorded_at: recordedAt } : {}),
          },
        ]
  })
}

/**
 * Records each variant's selling price in every currency a shopper is
 * priced in (the store's and every region's: lira, and the international
 * currency the daily rate run rewrites, docs/24 §3 D2-2) where it differs
 * from the last one recorded. Returns the rows written.
 */
export async function recordSellingPrices(
  container: Resolver,
  input: RecordSellingPricesInput
): Promise<number> {
  const ids = [...new Set(input.variant_ids)]
  const recordedAt = input.recorded_at ? new Date(input.recorded_at) : undefined
  const history = container.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
  let recorded = 0
  for (const currency of await pricedCurrencies(container)) {
    for (const chunk of chunksOf(ids, VARIANT_CHUNK)) {
      const [last, prices] = await Promise.all([
        history.lastPrices(chunk, [currency]),
        sellingPrices(container as MedusaContainer, chunk, currency),
      ])
      const rows = changedRows(last, prices, currency, input.reason, recordedAt)
      // Read again under a lock on each pair: only one of several runs at once writes a change
      const written = await history.recordChangedPrices(rows)
      recorded += written.length
    }
  }
  return recorded
}

/**
 * The step around `recordSellingPrices` (F4.2, ADR-0023). Reading the
 * price rather than trusting an event makes a repeated or late event
 * harmless: it finds nothing new, and two runs at once write a change
 * once (`recordChangedPrices` reads the last price again under a lock).
 *
 * No compensation: a row records a price that already applied.
 */
export const recordSellingPricesStep = createStep(
  "price-history-record-step",
  async (input: RecordSellingPricesInput, { container }) =>
    new StepResponse(await recordSellingPrices(container, input))
)
