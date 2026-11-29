import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { RUN_RULE, plannedPrices } from "../../../lib/exchange-rates/plan"
import type { PlannedPrice, VariantPrices } from "../../../lib/exchange-rates/plan"
import { logger } from "../../../lib/logging"
import { EXCHANGE_RATES_MODULE } from "../../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../../modules/exchange-rates/service"
import type { InternationalSettings } from "../../../modules/platform-settings/sections"
import { reconcileManualPrices } from "../manual-price-apply"
import type { PickedRate } from "./exchange-rate"

const PAGE = 200

const PRICE_FIELDS = [
  "id",
  "price_set.id",
  "price_set.prices.id",
  "price_set.prices.amount",
  "price_set.prices.currency_code",
  "price_set.prices.rules_count",
  "price_set.prices.price_list_id",
  "price_set.prices.min_quantity",
  "price_set.prices.max_quantity",
]

/** Every variant with its price set's prices, a page at a time. */
async function* variantPages(container: MedusaContainer): AsyncGenerator<VariantPrices[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  for (let skip = 0; ; skip += PAGE) {
    const { data } = await query.graph({
      entity: "product_variant",
      fields: PRICE_FIELDS,
      pagination: { skip, take: PAGE, order: { id: "ASC" } },
    })
    if (data.length === 0) {
      return
    }
    yield data
    if (data.length < PAGE) {
      return
    }
  }
}

/** What the compensation needs: the run, and each base price as it was. */
interface Written {
  run_id: string
  currency: string
  previous: { price_set_id: string; id: string; amount: number }[]
  created_base: string[]
}

/** The base prices and the run's kept prices for one page of planned prices. */
function pricesFor(planned: PlannedPrice[], currency: string, runId: string) {
  return planned.map((price) => ({
    priceSetId: price.price_set_id,
    prices: [
      // The base price, overwritten in place when there was one
      {
        ...(price.previous ? { id: price.previous.id } : {}),
        currency_code: currency,
        amount: price.amount,
        min_quantity: null,
        max_quantity: null,
        rules: {},
      },
      // The same price kept for carts locked to this run (`setPricingContext`)
      {
        currency_code: currency,
        amount: price.amount,
        min_quantity: null,
        max_quantity: null,
        rules: { [RUN_RULE]: runId },
      },
    ],
  }))
}

/**
 * The international currency's prices written from a rate (docs/24 §3
 * D1-2): a price run recorded, then every variant's base lira price
 * converted with the settings' margin and rounding, as the variant's base
 * price in that currency and as the run's kept price for locked carts.
 * Undone by putting each base price back, removing the ones it added and
 * the run's kept prices, and the run.
 */
export const writeExchangePricesStep = createStep(
  "international-write-exchange-prices",
  async (
    input: { settings: InternationalSettings; rate: PickedRate; at: string },
    { container }
  ) => {
    const rates = container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
    const pricing = container.resolve(Modules.PRICING)
    const { settings, rate } = input
    const run = await rates.recordRun({
      currency_code: rate.currency,
      source: rate.source,
      rate_date: rate.rate_date,
      rate_type: rate.rate_type,
      rate: rate.rate,
      margin_percent: String(settings.margin_percent),
      rounding: settings.rounding,
      variant_count: 0,
      applied_at: new Date(input.at),
    })
    const written: Written = {
      run_id: run.id,
      currency: rate.currency,
      previous: [],
      created_base: [],
    }
    let count = 0
    let skippedCount = 0
    // The hand-set prices each page read: what the run wrote for them (security review of PR #564, L1)
    const used = new Map<string, number | null>()
    for await (const page of variantPages(container)) {
      // Hand-set prices (D2-1) are written as they are, never the rate's
      const manual = await rates.manualPrices(
        page.map((variant) => variant.id),
        rate.currency
      )
      for (const [variantId, amount] of manual) {
        used.set(variantId, amount)
      }
      const { planned, skipped } = plannedPrices(
        page,
        {
          currency: rate.currency,
          rate: rate.rate,
          margin_percent: settings.margin_percent,
          rounding: settings.rounding,
        },
        manual
      )
      skippedCount += skipped.length
      if (planned.length === 0) {
        continue
      }
      for (const price of planned) {
        if (price.previous) {
          written.previous.push({ price_set_id: price.price_set_id, ...price.previous })
        }
      }
      await pricing.addPrices(
        pricesFor(planned, rate.currency, run.id) as Parameters<typeof pricing.addPrices>[0]
      )
      // The base prices this page added (a variant had none in the currency): a compensation removes them
      const fresh = planned.filter((price) => !price.previous).map((price) => price.price_set_id)
      if (fresh.length > 0) {
        const added = await pricing.listPrices(
          { price_set_id: fresh, currency_code: rate.currency },
          { relations: ["price_rules", "price_list"], take: null }
        )
        for (const price of added) {
          if (!price.price_rules?.length && !price.price_list) {
            written.created_base.push(price.id)
          }
        }
      }
      count += planned.length
    }
    // A hand-set price saved or cleared while the pages were written: as the table holds it now
    await reconcileManualPrices(
      container,
      rate.currency,
      used,
      await rates.manualPricesIn(rate.currency)
    )
    await rates.updateExchangePriceRuns({ id: run.id, variant_count: count })
    logger.info({
      event: "exchange_rates.prices_written",
      currency: rate.currency,
      rate_date: rate.rate_date,
      variants: count,
      skipped: skippedCount,
    })
    return new StepResponse({ run_id: run.id, variants: count, skipped: skippedCount }, written)
  },
  async (written: Written | undefined, { container }) => {
    if (!written) {
      return
    }
    const pricing = container.resolve(Modules.PRICING)
    const ruled = await pricing.listPriceRules(
      { attribute: RUN_RULE, value: written.run_id },
      { select: ["price_id"], take: null }
    )
    const removable = [
      ...ruled.flatMap((rule) => (rule.price_id ? [rule.price_id] : [])),
      ...written.created_base,
    ]
    if (removable.length > 0) {
      await pricing.removePrices(removable)
    }
    if (written.previous.length > 0) {
      await pricing.addPrices(
        written.previous.map((row) => ({
          priceSetId: row.price_set_id,
          prices: [
            {
              id: row.id,
              currency_code: written.currency,
              amount: row.amount,
              min_quantity: null,
              max_quantity: null,
              rules: {},
            },
          ],
        })) as Parameters<typeof pricing.addPrices>[0]
      )
    }
    await container
      .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
      .deleteExchangePriceRuns([written.run_id])
  }
)
