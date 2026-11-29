import type { InferTypeOf } from "@medusajs/framework/types"
import { MedusaService } from "@medusajs/framework/utils"
import type { RateSheet } from "../../lib/exchange-rates/source"
import { CartRateLock, ExchangePriceRun, ExchangeRate } from "./models"

export type ExchangeRateRow = InferTypeOf<typeof ExchangeRate>
export type ExchangePriceRunRow = InferTypeOf<typeof ExchangePriceRun>
export type CartRateLockRow = InferTypeOf<typeof CartRateLock>

/** What a run of the price job records (`recordRun`). */
export type PriceRunInput = Omit<
  ExchangePriceRunRow,
  "id" | "created_at" | "updated_at" | "deleted_at"
>

/**
 * Exchange rates, the price runs written from them and the carts locked
 * to a run (docs/24 §3 D1-2).
 */
class ExchangeRatesModuleService extends MedusaService({
  ExchangeRate,
  ExchangePriceRun,
  CartRateLock,
}) {
  /**
   * The sheet's rates for `currencies` stored, a day already stored kept
   * as it is. The rows created (a compensation takes them back) and the
   * row for each currency now.
   */
  async storeSheet(
    sheet: RateSheet,
    currencies: readonly string[],
    fetchedAt: Date
  ): Promise<{ created: string[]; rows: ExchangeRateRow[] }> {
    const created: string[] = []
    const rows: ExchangeRateRow[] = []
    for (const currency of currencies) {
      const rates = sheet.rates[currency]
      if (!rates) {
        continue
      }
      const key = { source: sheet.source, currency_code: currency, rate_date: sheet.rate_date }
      const [stored] = await this.listExchangeRates(key, { take: 1 })
      if (stored) {
        rows.push(stored)
        continue
      }
      const row = await this.createExchangeRates({
        ...key,
        forex_buying: rates.forex_buying,
        forex_selling: rates.forex_selling,
        fetched_at: fetchedAt,
      })
      created.push(row.id)
      rows.push(row)
    }
    return { created, rows }
  }

  /** The newest stored rate of a currency, by its day: the one kept when a fetch fails. */
  async lastRate(currency: string): Promise<ExchangeRateRow | null> {
    const [row] = await this.listExchangeRates(
      { currency_code: currency },
      { order: { rate_date: "DESC", fetched_at: "DESC" }, take: 1 }
    )
    return row ?? null
  }

  /** The newest price run of a currency: the one its base prices come from. */
  async lastRun(currency: string): Promise<ExchangePriceRunRow | null> {
    const [row] = await this.listExchangePriceRuns(
      { currency_code: currency },
      { order: { applied_at: "DESC" }, take: 1 }
    )
    return row ?? null
  }

  /** Runs applied before `before`: their kept prices can go. */
  async runsBefore(currency: string, before: Date): Promise<ExchangePriceRunRow[]> {
    return this.listExchangePriceRuns(
      { currency_code: currency, applied_at: { $lt: before } },
      { take: null }
    )
  }

  async recordRun(input: PriceRunInput): Promise<ExchangePriceRunRow> {
    return this.createExchangePriceRuns(input)
  }

  async lockOf(cartId: string): Promise<CartRateLockRow | null> {
    const [row] = await this.listCartRateLocks({ cart_id: cartId }, { take: 1 })
    return row ?? null
  }

  /**
   * Locks a cart to a run, once: a cart already locked keeps its run while
   * it stays in that currency. A cart that moved to another currency is
   * locked again. The lock now and whether this call wrote it.
   */
  async lockCart(
    cartId: string,
    run: Pick<ExchangePriceRunRow, "id" | "currency_code">,
    at: Date
  ): Promise<{ lock: CartRateLockRow; written: boolean }> {
    const existing = await this.lockOf(cartId)
    if (existing?.currency_code === run.currency_code) {
      return { lock: existing, written: false }
    }
    if (existing) {
      const lock = await this.updateCartRateLocks({
        id: existing.id,
        run_id: run.id,
        currency_code: run.currency_code,
        locked_at: at,
      })
      return { lock, written: true }
    }
    const lock = await this.createCartRateLocks({
      cart_id: cartId,
      run_id: run.id,
      currency_code: run.currency_code,
      locked_at: at,
    })
    return { lock, written: true }
  }
}

export default ExchangeRatesModuleService
