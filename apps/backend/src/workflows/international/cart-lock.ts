import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { RUN_RULE } from "../../lib/exchange-rates/plan"
import { EXCHANGE_RATES_MODULE } from "../../modules/exchange-rates"
import type ExchangeRatesModuleService from "../../modules/exchange-rates/service"
import type { ExchangePriceRunRow } from "../../modules/exchange-rates/service"
import { LOCK_DAYS } from "./exchange-prices"

const DAY_MS = 24 * 60 * 60 * 1000

const rates = (container: MedusaContainer) =>
  container.resolve<ExchangeRatesModuleService>(EXCHANGE_RATES_MODULE)

async function cartCurrency(container: MedusaContainer, cartId: string): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "currency_code"],
    filters: { id: cartId },
  })
  return (data[0] as { currency_code?: string | null } | undefined)?.currency_code ?? null
}

/**
 * Locks a cart to the newest price run of its currency (docs/24 §3 D1-2)
 * when it is in a foreign currency with a run to lock to; a lira cart, or
 * one already locked in its currency, is left alone. Its base prices came
 * from that run, so the lock changes no price today; it keeps them when
 * tomorrow's run writes new ones.
 */
export async function lockCartRate(
  container: MedusaContainer,
  cartId: string,
  now = new Date()
): Promise<ExchangePriceRunRow | null> {
  const currency = await cartCurrency(container, cartId)
  if (!currency || currency === "try") {
    return null
  }
  const run = await rates(container).lastRun(currency)
  if (!run) {
    return null
  }
  await rates(container).lockCart(cartId, run, now)
  return run
}

/**
 * The price run a cart's lines are priced at: its lock's, while the lock
 * is in the cart's currency and its run younger than `LOCK_DAYS` (the
 * run's kept prices are there). Null otherwise: the lines take the current prices.
 */
export async function lockedRun(
  container: MedusaContainer,
  cartId: string,
  currency: string | null,
  now = new Date()
): Promise<ExchangePriceRunRow | null> {
  if (!currency || currency === "try") {
    return null
  }
  const lock = await rates(container).lockOf(cartId)
  if (lock?.currency_code !== currency) {
    return null
  }
  const [run] = await rates(container).listExchangePriceRuns({ id: lock.run_id }, { take: 1 })
  // By the run's age, as the prune goes: past it, its kept prices are gone or going
  if (!run || now.getTime() - new Date(run.applied_at).getTime() >= LOCK_DAYS * DAY_MS) {
    return null
  }
  return run
}

/** The pricing context a locked cart adds: its run's kept prices match it, and win. */
export async function lockedPricingContext(
  container: MedusaContainer,
  cartId: string | undefined,
  currency?: string | null
): Promise<Record<string, string>> {
  if (!cartId) {
    return {}
  }
  const run = await lockedRun(
    container,
    cartId,
    currency === undefined ? await cartCurrency(container, cartId) : currency
  )
  return run ? { [RUN_RULE]: run.id } : {}
}

/**
 * The order metadata key the rate is kept under (docs/24 §5 row 11):
 * `qt_`, so a storefront cannot put it on the cart (security review M4).
 */
export const ORDER_RATE_KEY = "qt_exchange_rate"

/** What an order records of the rate it was priced at (docs/24 §5 row 11). */
export interface OrderExchangeRate {
  run_id: string
  currency: string
  source: string
  rate_date: string
  rate_type: string
  rate: string
  margin_percent: string
  rounding: string
}

/**
 * The rate an order placed from a cart was priced at: the cart's locked
 * run, or the newest run when the lock expired (its lines were repriced).
 * Null for a lira order.
 */
export async function orderRateOf(
  container: MedusaContainer,
  cartId: string,
  currency: string,
  now = new Date()
): Promise<OrderExchangeRate | null> {
  if (currency === "try") {
    return null
  }
  const run =
    (await lockedRun(container, cartId, currency, now)) ??
    (await rates(container).lastRun(currency))
  if (!run) {
    return null
  }
  return {
    run_id: run.id,
    currency: run.currency_code,
    source: run.source,
    rate_date: run.rate_date,
    rate_type: run.rate_type,
    rate: run.rate,
    margin_percent: run.margin_percent,
    rounding: run.rounding,
  }
}
