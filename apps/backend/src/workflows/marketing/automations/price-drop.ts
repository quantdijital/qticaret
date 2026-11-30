import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  DAY_MS,
  LOOKBACK_MS,
  bestDrop,
  priceDropOf,
} from "../../../lib/marketing-automations/rules"
import type { PriceStep } from "../../../lib/marketing-automations/rules"
import { fromMedusaAmount } from "../../../lib/money"
import { DISCOUNT_RULE } from "../../../lib/pricing/discount"
import type { AutomationSettings } from "../../../modules/platform-settings/sections"
import { PRICE_HISTORY_MODULE } from "../../../modules/price-history"
import type PriceHistoryModuleService from "../../../modules/price-history/service"
import { WISHLIST_MODULE } from "../../../modules/wishlist"
import type WishlistModuleService from "../../../modules/wishlist/service"
import { shopCurrency } from "../../pricing/variant-sale/read"
import type { Candidate } from "./candidates"

type Container = Pick<MedusaContainer, "resolve">

/** Price rows of the lookback read at most; wishlist lines matched at most. */
const RECENT_MAX = 2_000
const LINES_MAX = 1_000

const kurus = (value: unknown): number =>
  fromMedusaAmount(value as string | number, { allowRounding: true })

/**
 * Price drop (docs/27 M4): the signal is the wishlist (signed-in
 * customers only; stock alerts are for what cannot be bought). Starts
 * from the prices recorded in the lookback, in the shop's currency, so
 * old drops are never told, finds the wishlist lines of those variants
 * (or of their product, kept as a whole), and keeps a line whose price
 * came down at least `price_drop_percent` against what the customer saw
 * (`priceDropOf`). Once per line and price row.
 */
export async function priceDropCandidates(
  container: Container,
  settings: AutomationSettings,
  now: Date
): Promise<Candidate[]> {
  const currency = await shopCurrency(container)
  const prices = container.resolve<PriceHistoryModuleService>(PRICE_HISTORY_MODULE)
  const recent = await prices.listPriceRecords(
    {
      currency_code: currency,
      recorded_at: { $gte: new Date(now.getTime() - LOOKBACK_MS.price_drop) },
    },
    { select: ["variant_id"], take: RECENT_MAX }
  )
  const variantIds = [...new Set(recent.map((row) => row.variant_id))]
  if (variantIds.length === 0) {
    return []
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "product_id"],
    filters: { id: variantIds },
  })
  const productOf = new Map(
    (data as { id: string; product_id: string | null }[]).flatMap((row) =>
      row.product_id ? [[row.id, row.product_id] as const] : []
    )
  )
  const changedByProduct = new Map<string, string[]>()
  for (const [variant, product] of productOf) {
    changedByProduct.set(product, [...(changedByProduct.get(product) ?? []), variant])
  }
  const lines = (
    await container
      .resolve<WishlistModuleService>(WISHLIST_MODULE)
      .listWishlistItems(
        { product_id: [...changedByProduct.keys()] },
        { select: ["id", "customer_id", "product_id", "variant_id", "created_at"], take: LINES_MAX }
      )
  ).filter((line) => line.variant_id === "" || productOf.has(line.variant_id))
  if (lines.length === 0) {
    return []
  }
  const oldest = Math.min(...lines.map((line) => new Date(line.created_at).getTime()))
  const since = new Date(
    Math.min(oldest, now.getTime() - LOOKBACK_MS.price_drop - DISCOUNT_RULE.windowDays * DAY_MS)
  )
  const history = await prices.historyOf([...productOf.keys()], currency, since)
  const stepsOf = (variant: string): PriceStep[] =>
    (history.get(variant) ?? []).map((row) => ({
      id: row.id,
      at: new Date(row.recorded_at),
      amount: kurus(row.amount),
    }))
  const customers = await container
    .resolve(Modules.CUSTOMER)
    .listCustomers(
      { id: [...new Set(lines.map((line) => line.customer_id))] },
      { select: ["id", "email"], take: null }
    )
  const emails = new Map(
    customers.flatMap((row) => (row.email ? [[row.id, row.email] as const] : []))
  )
  return lines.flatMap((line): Candidate[] => {
    const email = emails.get(line.customer_id)
    const variants = line.variant_id
      ? [line.variant_id]
      : (changedByProduct.get(line.product_id) ?? [])
    const addedAt = new Date(line.created_at)
    const drops = variants.map((variant) => {
      const drop = priceDropOf(stepsOf(variant), addedAt, settings.price_drop_percent)
      return drop ? { ...drop, variant } : null
    })
    const drop = bestDrop(drops)
    const variant = drops.find((each) => each?.step_id === drop?.step_id)?.variant
    if (!email || !drop || !variant) {
      return []
    }
    return [
      {
        automation: "price_drop",
        subject_key: line.id,
        period_key: drop.step_id,
        source_id: line.id,
        customer_id: line.customer_id,
        email,
        facts: { variant_id: variant, before: drop.before, now: drop.now, currency },
      },
    ]
  })
}
