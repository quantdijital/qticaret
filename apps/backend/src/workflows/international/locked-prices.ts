import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"
import { ConflictError } from "../../lib/errors"
import { RUN_RULE, plannedPrices } from "../../lib/exchange-rates/plan"
import type { PlannedPrice } from "../../lib/exchange-rates/plan"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { PriceRounding } from "../../modules/platform-settings/sections/international"
import { lockedRun } from "./cart-lock"

/** A run's kept price for one price set. */
export interface KeptPrice {
  id: string
  amount: number
}

/** A kept price raised to the conversion of the variant's lira price now. */
export interface KeptPriceFix {
  price_set_id: string
  id: string
  amount: number
}

/**
 * The kept prices a run holds below what the variant's lira price now
 * converts to at that run's rate (security review M1): the lira price was
 * raised after the run, and a cart locked to it would pay the old price
 * for up to `LOCK_DAYS`. A lock keeps the rate, not a price the shop
 * changed: the higher of the two wins. A lowered lira price keeps the
 * kept price (the cart saw it); the next run brings it down.
 */
export function keptPriceFixes(
  planned: readonly PlannedPrice[],
  kept: ReadonlyMap<string, KeptPrice>
): KeptPriceFix[] {
  return planned.flatMap((price) => {
    const current = kept.get(price.price_set_id)
    return current && current.amount < price.amount
      ? [{ price_set_id: price.price_set_id, id: current.id, amount: price.amount }]
      : []
  })
}

/**
 * The `addPrices` input that raises kept prices: by id, amount only.
 * Never with `rules`: given the rules the price already has, Medusa's
 * `normalizePrices` hands the stored rule entities to `upsertWithReplace`,
 * whose `getEntityWithId` copies a managed rule, its price and that price's
 * rules over and over until the process runs out of memory (Medusa
 * 2.22.7; the international-region spec's OOM on PR #540). Left out, the
 * price's run rule is not touched.
 */
export function keptPriceUpdates(currency: string, fixes: readonly KeptPriceFix[]) {
  return fixes.map((fix) => ({
    priceSetId: fix.price_set_id,
    prices: [
      {
        id: fix.id,
        currency_code: currency,
        amount: fix.amount,
        min_quantity: null,
        max_quantity: null,
      },
    ],
  }))
}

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

/** The run's kept prices below the conversion of the cart's variants' lira prices now. */
export async function staleKeptPrices(
  container: MedusaContainer,
  cartId: string
): Promise<{ run_id: string; currency: string; fixes: KeptPriceFix[] } | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "currency_code", "items.variant_id"],
    filters: { id: cartId },
  })
  const cart = data[0] as
    | { currency_code?: string | null; items?: ({ variant_id?: string | null } | null)[] | null }
    | undefined
  const run = await lockedRun(container, cartId, cart?.currency_code ?? null)
  const variantIds = [
    ...new Set((cart?.items ?? []).flatMap((item) => (item?.variant_id ? [item.variant_id] : []))),
  ]
  if (!run || variantIds.length === 0) {
    return null
  }
  const { data: variants } = await query.graph({
    entity: "product_variant",
    fields: PRICE_FIELDS,
    filters: { id: variantIds },
  })
  // A hand-set price (D2-1) is what the kept price must reach, not the rate's
  const manual = await container
    .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
    .manualPrices(variantIds, run.currency_code)
  const { planned } = plannedPrices(
    variants,
    {
      currency: run.currency_code,
      rate: run.rate,
      margin_percent: Number(run.margin_percent),
      rounding: run.rounding as PriceRounding,
    },
    manual
  )
  if (planned.length === 0) {
    return null
  }
  const prices = await container.resolve(Modules.PRICING).listPrices(
    {
      price_set_id: planned.map((price) => price.price_set_id),
      currency_code: run.currency_code,
    },
    { relations: ["price_rules"], take: null }
  )
  const kept = new Map<string, KeptPrice>()
  for (const price of prices) {
    const ofRun = (price.price_rules ?? []).some(
      (rule) => rule.attribute === RUN_RULE && rule.value === run.id
    )
    if (ofRun && price.price_set_id) {
      kept.set(price.price_set_id, { id: price.id, amount: Number(price.amount) })
    }
  }
  return { run_id: run.id, currency: run.currency_code, fixes: keptPriceFixes(planned, kept) }
}

/**
 * At a payment's start: a locked cart's kept prices raised where the
 * shop raised a lira price since its run, its lines priced again, and the
 * start stopped for the shopper to see the new total (as add-on lines do).
 */
export const repriceLockedLinesStep = createStep(
  "international-reprice-locked-lines",
  async (input: { cart_id: string }, { container }) => {
    const stale = await staleKeptPrices(container, input.cart_id)
    if (!stale || stale.fixes.length === 0) {
      return new StepResponse({ repriced: 0 })
    }
    const pricing = container.resolve(Modules.PRICING)
    await pricing.addPrices(
      keptPriceUpdates(stale.currency, stale.fixes) as Parameters<typeof pricing.addPrices>[0]
    )
    await refreshCartItemsWorkflow(container).run({
      input: { cart_id: input.cart_id, force_refresh: true },
    })
    throw new ConflictError("cart.prices_changed")
  }
)

/** At completion: a locked cart whose kept prices fell behind is not placed. */
export async function assertKeptPricesCurrent(
  container: MedusaContainer,
  cartId: string
): Promise<void> {
  const stale = await staleKeptPrices(container, cartId)
  if (stale && stale.fixes.length > 0) {
    throw new ConflictError("cart.prices_changed")
  }
}
