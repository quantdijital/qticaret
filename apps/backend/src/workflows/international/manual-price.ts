import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { ValidationError } from "../../lib/errors"
import { foreignPricePlan } from "../../lib/exchange-rates/manual"
import { logger } from "../../lib/logging"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { VariantManualPriceRow } from "../../modules/exchange-rates/service"
import { internationalSettings } from "./gate"
import { foreignPriceFacts, productVariant } from "./manual-price-read"

export interface ManualPriceInput {
  product_id: string
  variant_id: string
  currency_code: string
  /** Whole cents (2999 is 29.99); null clears the hand-set price. */
  amount: number | null
  actor_id: string | null
}

/**
 * The variant is the product's, and the currency the international one
 * the settings name (docs/24 §3 D2-1): a price in another currency is
 * never one a cart could take. Read only.
 */
const checkManualPriceStep = createStep(
  "foreign-price-check",
  async (input: ManualPriceInput, { container }) => {
    await productVariant(container, input.product_id, input.variant_id)
    const { currency } = await internationalSettings(container)
    if (input.currency_code !== currency) {
      throw new ValidationError("foreign_price.currency_mismatch", {
        field: "currency_code",
        values: { currency: currency.toUpperCase() },
      })
    }
    return new StepResponse(true)
  }
)

interface Restore {
  variant_id: string
  currency: string
  before: VariantManualPriceRow | null
}

/** The hand-set price row written or removed; undone by putting the row back as it was. */
const putManualPriceStep = createStep(
  "foreign-price-put",
  async (input: ManualPriceInput, { container }) => {
    const { before } = await container
      .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
      .putManualPrice(input.variant_id, input.currency_code, input.amount, input.actor_id)
    return new StepResponse(true, {
      variant_id: input.variant_id,
      currency: input.currency_code,
      before,
    } satisfies Restore)
  },
  async (restore: Restore | undefined, { container }) => {
    if (!restore) {
      return
    }
    await container
      .resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
      .putManualPrice(
        restore.variant_id,
        restore.currency,
        restore.before ? restore.before.amount : null,
        restore.before?.updated_by ?? null
      )
  }
)

interface Written {
  price_set_id: string
  currency: string
  previous: { id: string; amount: number }[]
  created: string[]
  removed: number[]
}

/** One price row by id: amount only, never `rules` (see `keptPriceUpdates`: `upsertWithReplace` loops). */
const byId = (priceSetId: string, currency: string, id: string, amount: number) => ({
  priceSetId,
  prices: [{ id, currency_code: currency, amount, min_quantity: null, max_quantity: null }],
})

/** A base price added: no rule, no quantity tier. */
const base = (priceSetId: string, currency: string, amount: number) => ({
  priceSetId,
  prices: [{ currency_code: currency, amount, min_quantity: null, max_quantity: null, rules: {} }],
})

/**
 * The variant's prices in the currency written at once (`foreignPricePlan`):
 * the base price the page and new carts take, and the kept prices locked
 * carts take. Undone by putting each amount back, removing the base price
 * it added and adding back the one it removed.
 */
const applyManualPriceStep = createStep(
  "foreign-price-apply",
  async (input: ManualPriceInput, { container }) => {
    const variant = await productVariant(container, input.product_id, input.variant_id)
    const manual = input.amount === null ? null : input.amount / 100
    const facts = await foreignPriceFacts(container, variant, input.currency_code, manual)
    if (!facts.price_set_id) {
      throw new ValidationError("foreign_price.no_price_set")
    }
    const priceSetId = facts.price_set_id
    const plan = foreignPricePlan(facts)
    const pricing = container.resolve(Modules.PRICING)
    const currency = input.currency_code
    const written: Written = {
      price_set_id: priceSetId,
      currency,
      previous: facts.foreign
        .filter((price) => plan.update.some((change) => change.id === price.id))
        .map((price) => ({ id: price.id, amount: price.amount })),
      created: [],
      removed: facts.foreign
        .filter((price) => plan.remove.includes(price.id))
        .map((price) => price.amount),
    }
    if (plan.update.length > 0) {
      await pricing.addPrices(
        plan.update.map((change) =>
          byId(priceSetId, currency, change.id, change.amount)
        ) as Parameters<typeof pricing.addPrices>[0]
      )
    }
    if (plan.remove.length > 0) {
      await pricing.removePrices(plan.remove)
    }
    if (plan.create !== null) {
      const before = new Set(facts.foreign.map((price) => price.id))
      await pricing.addPrices([base(priceSetId, currency, plan.create)] as Parameters<
        typeof pricing.addPrices
      >[0])
      const now = await pricing.listPrices(
        { price_set_id: [priceSetId], currency_code: currency },
        { select: ["id"], take: null }
      )
      written.created = now.map((price) => price.id).filter((id) => !before.has(id))
    }
    logger.info({
      event: "foreign_price.applied",
      variant_id: input.variant_id,
      currency,
      manual: input.amount !== null,
      updated: plan.update.length,
      created: plan.create !== null,
      removed: plan.remove.length,
    })
    return new StepResponse(
      { updated: plan.update.length, created: plan.create !== null, removed: plan.remove.length },
      written
    )
  },
  async (written: Written | undefined, { container }) => {
    if (!written) {
      return
    }
    const pricing = container.resolve(Modules.PRICING)
    if (written.created.length > 0) {
      await pricing.removePrices(written.created)
    }
    const restore = [
      ...written.previous.map((row) =>
        byId(written.price_set_id, written.currency, row.id, row.amount)
      ),
      ...written.removed.map((amount) => base(written.price_set_id, written.currency, amount)),
    ]
    if (restore.length > 0) {
      await pricing.addPrices(restore as Parameters<typeof pricing.addPrices>[0])
    }
  }
)

/**
 * A variant's hand-set international price set or cleared (docs/24 §3
 * D2-1): stored, so every price run writes it instead of the rate's, and
 * written to the variant's prices now. One change at a time per variant.
 */
export const setManualPriceWorkflow = createWorkflow(
  "international-set-manual-price",
  (input: ManualPriceInput) => {
    const lock = transform({ input }, ({ input }) => `foreign-price:${input.variant_id}`)
    acquireLockStep({ key: lock, timeout: 5, ttl: 60 })
    checkManualPriceStep(input)
    putManualPriceStep(input)
    const applied = applyManualPriceStep(input)
    releaseLockStep({ key: lock })
    return new WorkflowResponse(applied)
  }
)
