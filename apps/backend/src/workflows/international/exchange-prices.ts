import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { RUN_RULE } from "../../lib/exchange-rates/plan"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { InternationalSettings } from "../../modules/platform-settings/sections"
import { fetchExchangeRateStep } from "./steps/exchange-rate"
import { writeExchangePricesStep } from "./steps/write-prices"

/**
 * How long a cart keeps the prices of the run it was locked to (docs/24
 * §3 D1-2). Older runs' kept prices are removed; a cart older than this
 * is priced at the current run and says so on its order.
 */
export const LOCK_DAYS = 7

/**
 * The kept prices of runs older than `LOCK_DAYS` removed, with the cart
 * locks to them; the runs stay (orders name them).
 */
export async function pruneLockedPrices(
  container: MedusaContainer,
  currency: string,
  now: Date
): Promise<number> {
  const before = new Date(now.getTime() - LOCK_DAYS * 24 * 60 * 60 * 1000)
  const rates = container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)
  const old = await rates.runsBefore(currency, before)
  if (old.length === 0) {
    return 0
  }
  // Their carts' locks go too: past the window no cart is priced by them (security review L3)
  await rates.pruneLocks(old.map((run) => run.id))
  const pricing = container.resolve(Modules.PRICING)
  const rules = await pricing.listPriceRules(
    { attribute: RUN_RULE, value: old.map((run) => run.id) },
    { select: ["price_id"], take: null }
  )
  const ids = [...new Set(rules.flatMap((rule) => (rule.price_id ? [rule.price_id] : [])))]
  if (ids.length > 0) {
    await pricing.removePrices(ids)
  }
  return ids.length
}

const pruneLockedPricesStep = createStep(
  "international-prune-locked-prices",
  async (input: { settings: InternationalSettings; at: string }, { container }) => {
    // Last and not undone: the prices it removes are no cart's any more
    return new StepResponse(
      await pruneLockedPrices(container, input.settings.currency, new Date(input.at))
    )
  }
)

export interface ExchangePricesInput {
  settings: InternationalSettings
  /** ISO time of the run. */
  at: string
}

/**
 * The daily price run (docs/24 §3 D1-2): today's TCMB rate fetched and
 * stored, the international currency's prices written from it, and the
 * kept prices of runs past the lock window removed. A failing fetch or
 * write leaves the last rate and prices as they were.
 */
export const refreshExchangePricesWorkflow = createWorkflow(
  "international-refresh-exchange-prices",
  (input: ExchangePricesInput) => {
    const rate = fetchExchangeRateStep(input)
    const written = writeExchangePricesStep({ settings: input.settings, rate, at: input.at })
    pruneLockedPricesStep(input)
    return new WorkflowResponse({ rate, written })
  }
)
