import type { MedusaContainer } from "@medusajs/framework/types"
import { generateEntityId } from "@medusajs/framework/utils"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { SETTLEMENT_FIRST_DAYS, SETTLEMENT_OVERLAP_DAYS } from "../../lib/marketplaces/settlements"
import type { RemoteSettlement } from "../../lib/marketplaces/settlements"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { noteCallFailed, noteCallWorked } from "./core"
import { marketplaceOf } from "./listings-context"
import { underChannelLock } from "./locks"
import { knexOf } from "./questions-store"
import { keepCursorAt, reportSkippedRows } from "./sync-progress"

type Container = Pick<MedusaContainer, "resolve">

const DAY_MS = 24 * 60 * 60 * 1000
/** Trendyol's window: fifteen days at most a query. */
export const SETTLEMENT_WINDOW_MS = 15 * DAY_MS

/** Where the next read starts: the last whole read, three days back (late payment dates). */
export async function settlementsSince(
  container: Container,
  channel: MarketplaceChannelName,
  now: Date
): Promise<Date> {
  const [run] = await marketplaceOf(container).listMarketplaceSyncRuns(
    { channel, market: DEFAULT_MARKET, kind: "settlements" },
    { take: 1, select: ["last_success_at"] }
  )
  const floor = now.getTime() - SETTLEMENT_FIRST_DAYS * DAY_MS
  const last = run?.last_success_at
    ? new Date(run.last_success_at).getTime() - SETTLEMENT_OVERLAP_DAYS * DAY_MS
    : floor
  return new Date(Math.max(floor, last))
}

// Medusa's bigNumber keeps its value twice: the numeric column and its raw JSON
const raw = (value: number | null) =>
  value === null ? null : JSON.stringify({ value: String(value), precision: 20 })

/**
 * One statement row, written once (review checklist 3): read again it
 * updates its payment date and figures, never makes a second row.
 */
async function upsertSettlement(
  container: Container,
  channel: MarketplaceChannelName,
  row: RemoteSettlement
): Promise<void> {
  await knexOf(container).raw(
    `INSERT INTO marketplace_settlement
       (id, channel, market, remote_id, transaction_type, order_number, package_id, barcode,
        transaction_at, payment_at, payment_order_id, debt, raw_debt, credit, raw_credit,
        commission_rate, raw_commission_rate, commission_amount, raw_commission_amount,
        seller_revenue, raw_seller_revenue, currency)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?, ?::jsonb, ?, ?::jsonb,
             ?, ?::jsonb, ?)
     ON CONFLICT (channel, market, remote_id, transaction_type) WHERE deleted_at IS NULL
     DO UPDATE SET
       order_number = EXCLUDED.order_number, package_id = EXCLUDED.package_id,
       barcode = EXCLUDED.barcode, transaction_at = EXCLUDED.transaction_at,
       payment_at = EXCLUDED.payment_at, payment_order_id = EXCLUDED.payment_order_id,
       debt = EXCLUDED.debt, raw_debt = EXCLUDED.raw_debt,
       credit = EXCLUDED.credit, raw_credit = EXCLUDED.raw_credit,
       commission_rate = EXCLUDED.commission_rate, raw_commission_rate = EXCLUDED.raw_commission_rate,
       commission_amount = EXCLUDED.commission_amount,
       raw_commission_amount = EXCLUDED.raw_commission_amount,
       seller_revenue = EXCLUDED.seller_revenue, raw_seller_revenue = EXCLUDED.raw_seller_revenue,
       currency = EXCLUDED.currency, updated_at = now()`,
    [
      generateEntityId(undefined, "mpstl"),
      channel,
      DEFAULT_MARKET,
      row.remoteId,
      row.type,
      row.orderNumber,
      row.packageId,
      row.barcode,
      row.transactionAt,
      row.paymentAt,
      row.paymentOrderId,
      row.debt,
      raw(row.debt),
      row.credit,
      raw(row.credit),
      row.commissionRate,
      raw(row.commissionRate),
      row.commissionAmount,
      raw(row.commissionAmount),
      row.sellerRevenue,
      raw(row.sellerRevenue),
      row.currency,
    ]
  )
}

/**
 * The settlement statement read (entegrator-ozellikleri.md §7.1): every
 * window since the last whole read, all read before anything is stored;
 * a window that fails stores the whole windows before it and the run is
 * not a success, so the next starts from the last whole window (review
 * checklist 5). Rows are idempotent by the marketplace's id and kind.
 */
export async function syncSettlements(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<{ read: number }> {
  const fetchSettlements = adapter.fetchSettlements?.bind(adapter)
  if (!fetchSettlements) {
    return { read: 0 }
  }
  const rows: RemoteSettlement[] = []
  let skipped = 0
  const start = await settlementsSince(container, channel, now)
  let since = start
  while (since < now) {
    const until = new Date(Math.min(now.getTime(), since.getTime() + SETTLEMENT_WINDOW_MS))
    try {
      const window = await fetchSettlements({ market: DEFAULT_MARKET }, { since, until })
      rows.push(...window.rows)
      skipped += window.skipped
    } catch (error) {
      await noteCallFailed(container, channel, error)
      if (since > start) {
        // The whole windows before this one stored, the cursor kept at their end (security review O2)
        await storeSettlements(container, channel, rows)
        await reportSkippedRows(container, channel, "settlements", skipped, now)
        await keepCursorAt(container, channel, "settlements", since)
      }
      throw error
    }
    since = until
  }
  await noteCallWorked(container, channel)
  await storeSettlements(container, channel, rows)
  await reportSkippedRows(container, channel, "settlements", skipped, now)
  return { read: rows.length }
}

async function storeSettlements(
  container: Container,
  channel: MarketplaceChannelName,
  rows: readonly RemoteSettlement[]
): Promise<void> {
  for (const row of rows) {
    await upsertSettlement(container, channel, row)
  }
}

/** The job's and the "yenile" button's run: one at a time a channel. */
export const syncSettlementsLocked = (
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter
) =>
  underChannelLock(container, channel, "settlements", () =>
    syncSettlements(container, channel, adapter)
  )
