import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { ForeignPrice, ForeignPriceFacts } from "../../lib/exchange-rates/manual"
import { RUN_RULE, convertedOrNull } from "../../lib/exchange-rates/plan"
import type { ConversionTerms, PriceRow } from "../../lib/exchange-rates/plan"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { ExchangePriceRunRow } from "../../modules/exchange-rates/service"
import type { PriceRounding } from "../../modules/platform-settings/sections/international"
import { internationalSettings } from "./gate"

type Resolver = Pick<MedusaContainer, "resolve">

const PRICE_FIELDS = [
  "price_set.id",
  "price_set.prices.id",
  "price_set.prices.amount",
  "price_set.prices.currency_code",
  "price_set.prices.rules_count",
  "price_set.prices.price_list_id",
  "price_set.prices.min_quantity",
  "price_set.prices.max_quantity",
]

export interface VariantRow {
  id: string
  title?: string | null
  sku?: string | null
  product_id?: string | null
  price_set?: { id: string; prices?: (PriceRow | null)[] | null } | null
}

const rates = (container: Resolver) =>
  container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)

/** A run's conversion terms. */
export const termsOf = (run: ExchangePriceRunRow): ConversionTerms => ({
  currency: run.currency_code,
  rate: run.rate,
  margin_percent: Number(run.margin_percent),
  rounding: run.rounding as PriceRounding,
})

const pricesOf = (variant: VariantRow): PriceRow[] =>
  (variant.price_set?.prices ?? []).flatMap((row) => (row ? [row] : []))

/** A product's variants with their prices; not found when the product has none. */
async function variantsOf(container: Resolver, filters: Record<string, unknown>) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "title", "sku", "product_id", ...PRICE_FIELDS],
    filters,
  })
  return data as VariantRow[]
}

/** A variant with its prices, or null. */
export async function variantById(
  container: Resolver,
  variantId: string
): Promise<VariantRow | null> {
  const [variant] = await variantsOf(container, { id: variantId })
  return variant ?? null
}

/** A variant of the product, or not found (an id of another product's is not found too). */
export async function productVariant(
  container: Resolver,
  productId: string,
  variantId: string
): Promise<VariantRow> {
  const [variant] = await variantsOf(container, { id: variantId })
  if (variant?.product_id !== productId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "foreign_price.variant_not_found")
  }
  return variant
}

/** The variant's prices in the currency: its base one and the runs' kept ones (price lists left out). */
async function foreignPrices(
  container: Resolver,
  priceSetId: string,
  currency: string
): Promise<ForeignPrice[]> {
  const rows = await container
    .resolve(Modules.PRICING)
    .listPrices(
      { price_set_id: [priceSetId], currency_code: currency },
      { relations: ["price_rules", "price_list"], take: null }
    )
  return rows.flatMap((row) => {
    if (row.price_list || row.min_quantity || row.max_quantity) {
      return []
    }
    const rules = row.price_rules ?? []
    const run = rules.find((rule) => rule.attribute === RUN_RULE)
    if (rules.length > 0 && !run) {
      return []
    }
    return [{ id: row.id, amount: Number(row.amount), run_id: run ? run.value : null }]
  })
}

/** What `foreignPricePlan` needs for one variant, with its price set's id. */
export async function foreignPriceFacts(
  container: Resolver,
  variant: VariantRow,
  currency: string,
  manual: number | null
): Promise<ForeignPriceFacts & { price_set_id: string | null }> {
  const priceSetId = variant.price_set?.id ?? null
  const foreign = priceSetId ? await foreignPrices(container, priceSetId, currency) : []
  const runIds = [...new Set(foreign.flatMap((price) => (price.run_id ? [price.run_id] : [])))]
  const [last, runs] = await Promise.all([
    rates(container).lastRun(currency),
    runIds.length > 0
      ? rates(container).listExchangePriceRuns({ id: runIds }, { take: null })
      : Promise.resolve([]),
  ])
  return {
    price_set_id: priceSetId,
    manual,
    prices: pricesOf(variant),
    foreign,
    last: last ? termsOf(last) : null,
    runs: new Map(runs.map((run) => [run.id, termsOf(run)])),
  }
}

/** One variant's international price as the panel shows it; amounts as Medusa writes them (29.99). */
export interface ForeignPriceView {
  id: string
  title: string | null
  sku: string | null
  /** The newest run's conversion of the lira price; null before a run or without a lira price. */
  rate_price: number | null
  /** The hand-set price, null when the rate's is used. */
  manual: number | null
}

/**
 * `GET /admin/products/:id/foreign-prices` (docs/24 §3 D2-1): the
 * international currency, whether the shop sells abroad, the newest
 * run's day, and each variant's rate price and hand-set price.
 */
export async function productForeignPrices(container: Resolver, productId: string) {
  const settings = await internationalSettings(container as MedusaContainer)
  const currency = settings.currency
  const variants = await variantsOf(container, { product_id: productId })
  const [last, manual] = await Promise.all([
    rates(container).lastRun(currency),
    rates(container).manualPrices(
      variants.map((variant) => variant.id),
      currency
    ),
  ])
  const terms = last ? termsOf(last) : null
  return {
    currency_code: currency,
    international_sales: settings.international_sales,
    rate_date: last?.rate_date ?? null,
    variants: variants.map((variant): ForeignPriceView => ({
      id: variant.id,
      title: variant.title ?? null,
      sku: variant.sku ?? null,
      rate_price: terms ? convertedOrNull(pricesOf(variant), terms) : null,
      manual: manual.get(variant.id) ?? null,
    })),
  }
}
