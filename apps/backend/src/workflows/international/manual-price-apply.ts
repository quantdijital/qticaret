import type { IPricingModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { foreignPricePlan } from "../../lib/exchange-rates/manual"
import { RUN_RULE } from "../../lib/exchange-rates/plan"
import { logger } from "../../lib/logging"
import { foreignPriceFacts, variantById } from "./manual-price-read"
import type { VariantRow } from "./manual-price-read"

type Resolver = Pick<MedusaContainer, "resolve">

/** What `undoForeignPrice` needs: each price as it was, the prices added and removed. */
export interface ForeignPriceWritten {
  price_set_id: string
  currency: string
  previous: { id: string; amount: number }[]
  created: string[]
  removed: { amount: number; run_id: string | null }[]
}

/** One price row by id: amount only, never `rules` (see `keptPriceUpdates`: `upsertWithReplace` loops). */
const byId = (priceSetId: string, currency: string, id: string, amount: number) => ({
  priceSetId,
  prices: [{ id, currency_code: currency, amount, min_quantity: null, max_quantity: null }],
})

/** A new price: the base one (no rule) or a run's kept one; never an existing row with rules. */
const fresh = (priceSetId: string, currency: string, amount: number, runId: string | null) => ({
  priceSetId,
  prices: [
    {
      currency_code: currency,
      amount,
      min_quantity: null,
      max_quantity: null,
      rules: runId ? { [RUN_RULE]: runId } : {},
    },
  ],
})

type AddInput = Parameters<IPricingModuleService["addPrices"]>[0]

/**
 * One variant's prices in the currency written for its hand-set price
 * (`foreignPricePlan`), `manual` null for the rate's: the base price the
 * page and new carts take, and the kept prices locked carts take.
 */
export async function applyForeignPrice(
  container: Resolver,
  variant: VariantRow,
  currency: string,
  manual: number | null
): Promise<ForeignPriceWritten> {
  const facts = await foreignPriceFacts(container, variant, currency, manual)
  if (!facts.price_set_id) {
    throw new ValidationError("foreign_price.no_price_set")
  }
  const priceSetId = facts.price_set_id
  const plan = foreignPricePlan(facts)
  const pricing = container.resolve(Modules.PRICING)
  const written: ForeignPriceWritten = {
    price_set_id: priceSetId,
    currency,
    previous: facts.foreign
      .filter((price) => plan.update.some((change) => change.id === price.id))
      .map((price) => ({ id: price.id, amount: price.amount })),
    created: [],
    removed: facts.foreign
      .filter((price) => plan.remove.includes(price.id))
      .map((price) => ({ amount: price.amount, run_id: price.run_id })),
  }
  if (plan.update.length > 0) {
    await pricing.addPrices(
      plan.update.map((change) => byId(priceSetId, currency, change.id, change.amount)) as AddInput
    )
  }
  if (plan.remove.length > 0) {
    await pricing.removePrices(plan.remove)
  }
  if (plan.create !== null) {
    const before = new Set(facts.foreign.map((price) => price.id))
    await pricing.addPrices([fresh(priceSetId, currency, plan.create, null)] as AddInput)
    const now = await pricing.listPrices(
      { price_set_id: [priceSetId], currency_code: currency },
      { select: ["id"], take: null }
    )
    written.created = now.map((price) => price.id).filter((id) => !before.has(id))
  }
  logger.info({
    event: "foreign_price.applied",
    variant_id: variant.id,
    currency,
    manual: manual !== null,
    updated: plan.update.length,
    created: plan.create !== null,
    removed: plan.remove.length,
  })
  return written
}

/** `applyForeignPrice` undone: each amount back, the price it added gone, the ones it removed added back. */
export async function undoForeignPrice(
  container: Resolver,
  written: ForeignPriceWritten
): Promise<void> {
  const pricing = container.resolve(Modules.PRICING)
  if (written.created.length > 0) {
    await pricing.removePrices(written.created)
  }
  const restore = [
    ...written.previous.map((row) =>
      byId(written.price_set_id, written.currency, row.id, row.amount)
    ),
    ...written.removed.map((row) =>
      fresh(written.price_set_id, written.currency, row.amount, row.run_id)
    ),
  ]
  if (restore.length > 0) {
    await pricing.addPrices(restore as AddInput)
  }
}

/**
 * The variants whose hand-set price changed while a run wrote its pages
 * (security review of PR #564, L1): the run read one amount (or none),
 * the table now holds another. Each with the amount it should have now.
 */
export function manualDrift(
  used: ReadonlyMap<string, number | null>,
  now: ReadonlyMap<string, number>
): { variant_id: string; manual: number | null }[] {
  const drift: { variant_id: string; manual: number | null }[] = []
  for (const [variantId, amount] of used) {
    const current = now.get(variantId) ?? null
    if (current !== amount) {
      drift.push({ variant_id: variantId, manual: current })
    }
  }
  for (const [variantId, amount] of now) {
    if (!used.has(variantId)) {
      drift.push({ variant_id: variantId, manual: amount })
    }
  }
  return drift
}

/**
 * After a run's pages: a hand-set price saved or cleared while it ran is
 * written again as the table holds it now, so the run never leaves a
 * stale amount behind. `used` holds every variant the run wrote a
 * hand-set price for; a variant it did not see with one is checked too.
 */
export async function reconcileManualPrices(
  container: Resolver,
  currency: string,
  used: ReadonlyMap<string, number | null>,
  now: ReadonlyMap<string, number>
): Promise<number> {
  const drift = manualDrift(used, now)
  for (const change of drift) {
    const variant = await variantById(container, change.variant_id)
    if (variant?.price_set?.id) {
      await applyForeignPrice(container, variant, currency, change.manual)
    }
  }
  return drift.length
}
