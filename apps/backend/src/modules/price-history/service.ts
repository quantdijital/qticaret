import type { Context, InferTypeOf } from "@medusajs/framework/types"
import {
  InjectManager,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils"
import { PriceRecord } from "./models/price-record"
import { samePrice } from "./same-price"

export type PriceRecordRow = InferTypeOf<typeof PriceRecord>
export type PriceRecordReason = PriceRecordRow["reason"]

export interface PriceRecordInput {
  variant_id: string
  currency_code: string
  /** Lira, as Medusa's amounts are (899.9). */
  amount: number
  original_amount: number
  price_list_id: string | null
  reason: PriceRecordReason
  recorded_at?: Date
}

/** The last price recorded for a variant in a currency, as lira strings. */
export interface LastPrice {
  variant_id: string
  currency_code: string
  amount: string
  original_amount: string
  price_list_id: string | null
}

interface Executor {
  execute: (sql: string, params: unknown[]) => Promise<unknown>
}

// One binding per value: the driver spreads an array binding into a list
const placeholders = (values: readonly unknown[]) => values.map(() => "?").join(", ")

/** Each variant's last record per currency (by when it began, then write order). */
async function lastPricesOf(
  manager: Executor,
  variantIds: readonly string[],
  currencyCodes: readonly string[]
): Promise<LastPrice[]> {
  if (variantIds.length === 0 || currencyCodes.length === 0) {
    return []
  }
  return (await manager.execute(
    `SELECT DISTINCT ON (variant_id, currency_code)
            variant_id, currency_code, amount::text AS amount,
            original_amount::text AS original_amount, price_list_id
       FROM price_record
      WHERE deleted_at IS NULL
        AND variant_id IN (${placeholders(variantIds)})
        AND currency_code IN (${placeholders(currencyCodes)})
      ORDER BY variant_id, currency_code, recorded_at DESC, seq DESC`,
    [...variantIds, ...currencyCodes]
  )) as LastPrice[]
}

function refuseWrite(): never {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "price records are append-only")
}

/**
 * The selling price history (F4.2, ADR-0023): records are appended and
 * read, never changed or taken back; each says what a price was from a
 * moment on.
 */
class PriceHistoryModuleService extends MedusaService({ PriceRecord }) {
  /**
   * Each variant's price in force last in each of these currencies: by when
   * it began, then by write order (as the history reads); none before its first.
   */
  @InjectManager()
  async lastPrices(
    variantIds: string[],
    currencyCodes: string[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<LastPrice[]> {
    return lastPricesOf(sharedContext.manager as Executor, variantIds, currencyCodes)
  }

  /**
   * Appends the prices that differ from the last recorded for their
   * variant and currency, read again under a lock on each pair (docs/24 §3
   * D2-2): a rate run's two price events per variant, the hourly check and
   * a list's boundary may all record one change at once; only the first
   * writes it. The locks are the transaction's, taken in one order.
   */
  @InjectTransactionManager()
  async recordChangedPrices(
    input: PriceRecordInput[],
    @MedusaContext() sharedContext: Context = {}
  ): Promise<PriceRecordRow[]> {
    if (input.length === 0) {
      return []
    }
    const manager = sharedContext.transactionManager as Executor
    const pairs = [...new Set(input.map((row) => `${row.variant_id}:${row.currency_code}`))].sort()
    for (const pair of pairs) {
      await manager.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`price_record:${pair}`])
    }
    const last = new Map(
      (
        await lastPricesOf(
          manager,
          [...new Set(input.map((row) => row.variant_id))],
          [...new Set(input.map((row) => row.currency_code))]
        )
      ).map((row) => [`${row.variant_id}:${row.currency_code}`, row])
    )
    const fresh: PriceRecordInput[] = []
    for (const row of input) {
      const key = `${row.variant_id}:${row.currency_code}`
      if (!samePrice(last.get(key), row)) {
        fresh.push(row)
        // A second row for one pair in the same call compares with this one
        last.set(key, {
          ...row,
          amount: String(row.amount),
          original_amount: String(row.original_amount),
        })
      }
    }
    if (fresh.length === 0) {
      return []
    }
    const now = new Date()
    return super.createPriceRecords(
      fresh.map((row) => ({ ...row, recorded_at: row.recorded_at ?? now })),
      sharedContext
    )
  }

  /**
   * A variant's prices in a currency that applied from `since` on: the one
   * already in force then (its last record before), and every later one,
   * oldest first.
   */
  @InjectManager()
  async pricesSince(
    variantId: string,
    currencyCode: string,
    since: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<PriceRecordRow[]> {
    const key = { variant_id: variantId, currency_code: currencyCode }
    const [inForce] = await this.listPriceRecords(
      { ...key, recorded_at: { $lt: since } },
      { order: { recorded_at: "DESC", seq: "DESC" }, take: 1 },
      sharedContext
    )
    const later = await this.listPriceRecords(
      { ...key, recorded_at: { $gte: since } },
      { order: { recorded_at: "ASC", seq: "ASC" }, take: null },
      sharedContext
    )
    return inForce ? [inForce, ...later] : later
  }

  /**
   * The recorded prices of the variants in one currency, oldest first, by
   * variant: from `since` on, with the one already in force then first
   * (its last record before); without `since`, all of them. A foreign
   * currency's price moves with the daily rate (docs/24 §3 D2-2), so a
   * public read is always bounded.
   */
  @InjectManager()
  async historyOf(
    variantIds: readonly string[],
    currencyCode: string,
    since?: Date,
    @MedusaContext() sharedContext: Context = {}
  ): Promise<Map<string, PriceRecordRow[]>> {
    const byVariant = new Map<string, PriceRecordRow[]>()
    if (variantIds.length === 0) {
      return byVariant
    }
    const ids = [...variantIds]
    const inForce = since
      ? ((await (sharedContext.manager as Executor).execute(
          `SELECT DISTINCT ON (variant_id) id
             FROM price_record
            WHERE deleted_at IS NULL
              AND currency_code = ?
              AND recorded_at < ?
              AND variant_id IN (${placeholders(ids)})
            ORDER BY variant_id, recorded_at DESC, seq DESC`,
          [currencyCode, since, ...ids]
        )) as { id: string }[])
      : []
    const [first, later] = await Promise.all([
      inForce.length > 0
        ? this.listPriceRecords({ id: inForce.map((row) => row.id) }, { take: null }, sharedContext)
        : Promise.resolve([]),
      this.listPriceRecords(
        {
          variant_id: ids,
          currency_code: currencyCode,
          ...(since ? { recorded_at: { $gte: since } } : {}),
        },
        { order: { recorded_at: "ASC", seq: "ASC" }, take: null },
        sharedContext
      ),
    ])
    for (const row of [...first, ...later]) {
      byVariant.set(row.variant_id, [...(byVariant.get(row.variant_id) ?? []), row])
    }
    return byVariant
  }

  async recordPrices(input: PriceRecordInput[]): Promise<PriceRecordRow[]> {
    if (input.length === 0) {
      return []
    }
    const now = new Date()
    return super.createPriceRecords(
      input.map((row) => ({ ...row, recorded_at: row.recorded_at ?? now }))
    )
  }

  // The generated writers stay unreachable: a record is never changed or removed
  override createPriceRecords = refuseWrite
  override updatePriceRecords = refuseWrite
  override deletePriceRecords = refuseWrite
  override softDeletePriceRecords = refuseWrite
  override restorePriceRecords = refuseWrite
}

export default PriceHistoryModuleService
