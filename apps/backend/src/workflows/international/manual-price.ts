import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { ValidationError } from "../../lib/errors"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { VariantManualPriceRow } from "../../modules/exchange-rates/service"
import { internationalSettings } from "./gate"
import { applyForeignPrice, undoForeignPrice } from "./manual-price-apply"
import type { ForeignPriceWritten } from "./manual-price-apply"
import { productVariant } from "./manual-price-read"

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

/**
 * The variant's prices in the currency written at once (`applyForeignPrice`);
 * undone by `undoForeignPrice`.
 */
const applyManualPriceStep = createStep(
  "foreign-price-apply",
  async (input: ManualPriceInput, { container }) => {
    const variant = await productVariant(container, input.product_id, input.variant_id)
    const manual = input.amount === null ? null : input.amount / 100
    const written = await applyForeignPrice(container, variant, input.currency_code, manual)
    return new StepResponse(
      {
        updated: written.previous.length,
        created: written.created.length > 0,
        removed: written.removed.length,
      },
      written
    )
  },
  async (written: ForeignPriceWritten | undefined, { container }) => {
    if (written) {
      await undoForeignPrice(container, written)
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
