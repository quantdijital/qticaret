import type { InferTypeOf } from "@medusajs/framework/types"
import { MedusaService } from "@medusajs/framework/utils"
import { uniqueViolationKeys } from "../../lib/errors/db"
import type { RateSheet } from "../../lib/exchange-rates/source"
import {
  CartRateLock,
  ExchangePriceRun,
  ExchangeRate,
  VariantManualPrice,
} from "./models/exchange-rates"

export type ExchangeRateRow = InferTypeOf<typeof ExchangeRate>
export type ExchangePriceRunRow = InferTypeOf<typeof ExchangePriceRun>
export type CartRateLockRow = InferTypeOf<typeof CartRateLock>
export type VariantManualPriceRow = InferTypeOf<typeof VariantManualPrice>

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
  VariantManualPrice,
}) {
  /**
   * The hand-set prices of `variantIds` in a currency (docs/24 §3 D2-1),
   * as Medusa amounts (29.99) by variant id.
   */
  async manualPrices(
    variantIds: readonly string[],
    currency: string
  ): Promise<Map<string, number>> {
    if (variantIds.length === 0) {
      return new Map()
    }
    const rows = await this.listVariantManualPrices(
      { variant_id: [...variantIds], currency_code: currency },
      { take: null }
    )
    return new Map(rows.map((row) => [row.variant_id, row.amount / 100]))
  }

  /** Every hand-set price in a currency, by variant id (Medusa amounts). */
  async manualPricesIn(currency: string): Promise<Map<string, number>> {
    const rows = await this.listVariantManualPrices({ currency_code: currency }, { take: null })
    return new Map(rows.map((row) => [row.variant_id, row.amount / 100]))
  }

  async manualPriceOf(variantId: string, currency: string): Promise<VariantManualPriceRow | null> {
    const [row] = await this.listVariantManualPrices(
      { variant_id: variantId, currency_code: currency },
      { take: 1 }
    )
    return row ?? null
  }

  /**
   * A variant's hand-set price written, `cents` null removing it. The row
   * as it was before (a compensation puts it back) and as it is now.
   */
  async putManualPrice(
    variantId: string,
    currency: string,
    cents: number | null,
    by: string | null
  ): Promise<{ before: VariantManualPriceRow | null; after: VariantManualPriceRow | null }> {
    const before = await this.manualPriceOf(variantId, currency)
    if (cents === null) {
      if (before) {
        await this.deleteVariantManualPrices([before.id])
      }
      return { before, after: null }
    }
    const after = before
      ? await this.updateVariantManualPrices({ id: before.id, amount: cents, updated_by: by })
      : await this.createVariantManualPrices({
          variant_id: variantId,
          currency_code: currency,
          amount: cents,
          updated_by: by,
        })
    return { before, after }
  }

  /**
   * The sheet's rates for `currencies` stored, a day already stored kept
   * as it is. The rows created (a compensation takes them back) and the
   * row for each currency now.
   *
   * `sideCurrencies` are kept beside the priced ones (the euro for the ETGB
   * limit, docs/24 D2-5): stored when new, never priced with, and a row of
   * theirs rejected by the jump guard stays rejected (security review of
   * #567): only the priced currency's run, past the guard or the platform
   * admin's approval, takes a rejected bulletin back.
   */
  async storeSheet(
    sheet: RateSheet,
    currencies: readonly string[],
    fetchedAt: Date,
    sideCurrencies: readonly string[] = []
  ): Promise<{ created: string[]; rows: ExchangeRateRow[] }> {
    const created: string[] = []
    const rows: ExchangeRateRow[] = []
    const side = new Set(sideCurrencies.filter((currency) => !currencies.includes(currency)))
    for (const currency of [...currencies, ...side]) {
      const rates = sheet.rates[currency]
      if (!rates) {
        continue
      }
      const key = { source: sheet.source, currency_code: currency, rate_date: sheet.rate_date }
      const [stored] = await this.listExchangeRates(key, { take: 1 })
      if (stored?.rejected_at && side.has(currency)) {
        // A side currency's rejected bulletin is left as it is, unread (`lastRate` skips it)
        continue
      }
      if (stored?.rejected_at) {
        // A bulletin rejected earlier and taken now (the platform admin accepted it)
        rows.push(await this.updateExchangeRates({ id: stored.id, rejected_at: null }))
        continue
      }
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

  /** The newest stored rate of a currency, by its day: the one kept when a fetch fails. Never a rejected one. */
  async lastRate(currency: string): Promise<ExchangeRateRow | null> {
    const [row] = await this.listExchangeRates(
      { currency_code: currency, rejected_at: null },
      { order: { rate_date: "DESC", fetched_at: "DESC" }, take: 1 }
    )
    return row ?? null
  }

  /**
   * A bulletin whose rate moved past the daily guard kept as rejected
   * (security review M2), for the platform admin to see and accept; a day
   * already stored is left as it is.
   */
  async storeRejected(
    sheet: RateSheet,
    currency: string,
    fetchedAt: Date
  ): Promise<ExchangeRateRow | null> {
    const rates = sheet.rates[currency]
    if (!rates) {
      return null
    }
    const key = { source: sheet.source, currency_code: currency, rate_date: sheet.rate_date }
    const [stored] = await this.listExchangeRates(key, { take: 1 })
    if (stored) {
      return stored
    }
    return this.createExchangeRates({
      ...key,
      forex_buying: rates.forex_buying,
      forex_selling: rates.forex_selling,
      fetched_at: fetchedAt,
      rejected_at: fetchedAt,
    })
  }

  /** The locks of runs whose kept prices went (security review L3): no cart is priced by them. */
  async pruneLocks(runIds: readonly string[]): Promise<number> {
    if (runIds.length === 0) {
      return 0
    }
    const locks = await this.listCartRateLocks(
      { run_id: [...runIds] },
      { select: ["id"], take: null }
    )
    if (locks.length > 0) {
      await this.deleteCartRateLocks(locks.map((lock) => lock.id))
    }
    return locks.length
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
    try {
      return await this.writeLock_(cartId, run, at)
    } catch (error) {
      // Two requests locking a new cart at once both find none and insert it (security
      // review L2): the second's insert hits the unique cart id and reads the first's lock
      if (!uniqueViolationKeys(error)?.includes("cart_id")) {
        throw error
      }
      return this.writeLock_(cartId, run, at)
    }
  }

  protected async writeLock_(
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
