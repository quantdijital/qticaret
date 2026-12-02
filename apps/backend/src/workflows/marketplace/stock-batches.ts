import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { BATCH_RESULT_TTL_MS, outcomeOf } from "../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { refusedHash } from "../../lib/marketplaces/stock-price"
import { turkeyDay } from "../../lib/marketplaces/price-reference"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { storedKurus } from "./stock-data"
import { recordPricesInForce } from "./stock-history"

type Container = Pick<MedusaContainer, "resolve">

/** Batches read a run at most. */
const BATCHES_A_RUN = 20
/** Batches looked at a run at most (the expired ones are let go without a read). */
const REFS_A_RUN = 200
/** Sent lines scanned for their batches: a thousand-line batch counts once. */
const HEADS_TAKE = 5000

const BATCH_FIELDS = [
  "id",
  "variant_id",
  "remote_key",
  "stock_batch_ref",
  "stock_sent_at",
  "stock_price_hash",
  "last_sent_price",
  "stock_prev_stock",
  "stock_prev_price",
] as const

/**
 * The stock-price batches' per-line results (T-P4, the `batchRequestId`
 * a send left on its listings): a refused line's hash is cleared (the next
 * run sends it again) and its reasons are a `stock_price_failed` issue with
 * the marketplace's words, and its last stock and price go back to what
 * stood before; an accepted line's price enters the history. A
 * batch past the marketplace's four hours is let go unread: the listings
 * reconcile reads the remote stock and price and clears a differing hash.
 * A read that fails leaves the batch for the next run.
 */
export async function readStockBatches(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date = new Date()
): Promise<{ refused: number }> {
  const outcome = { refused: 0 }
  if (!adapter.pollStockPrice) {
    return outcome
  }
  const marketplace = marketplaceOf(container)
  // The batches first (oldest sent first), then each batch's lines whole: a batch is
  // never read split across runs (PR #645 D4)
  const heads: Pick<BatchRow, "stock_batch_ref">[] = await marketplace.listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, stock_batch_ref: { $ne: null } },
    { select: ["stock_batch_ref"], take: HEADS_TAKE, order: { stock_sent_at: "ASC" } }
  )
  const refs = [
    ...new Set(heads.flatMap((row) => (row.stock_batch_ref ? [row.stock_batch_ref] : []))),
  ]
  let read = 0
  for (const ref of refs.slice(0, REFS_A_RUN)) {
    const listings: BatchRow[] = await marketplace.listMarketplaceListings(
      { channel, market: DEFAULT_MARKET, stock_batch_ref: ref },
      { select: [...BATCH_FIELDS], take: null }
    )
    if (listings.length === 0) {
      continue
    }
    const sentAt = Math.min(
      ...listings.map((row) => (row.stock_sent_at ? new Date(row.stock_sent_at).getTime() : 0))
    )
    if (at.getTime() - sentAt > BATCH_RESULT_TTL_MS) {
      // Unread past four hours: taken as in force (its lower price only lowers the reference);
      // the listings reconcile reads the real values and clears a differing hash
      await settle(container, channel, ref, listings, new Set())
      continue
    }
    if (read >= BATCHES_A_RUN) {
      break
    }
    read++
    let poll
    try {
      poll = await adapter.pollStockPrice({ market: DEFAULT_MARKET }, ref)
    } catch (error) {
      logger.warn({
        event: "marketplaces.stock_batch_read_failed",
        channel,
        err: errorSummary(error),
      })
      continue
    }
    if (!poll.done) {
      continue
    }
    const outcomes = new Map(poll.items.map((item) => [item.key, item]))
    const issues: IssueInput[] = []
    const refused = new Set<string>()
    for (const row of listings) {
      const line = outcomeOf(outcomes, poll, row.remote_key ?? "")
      if (line && !line.ok) {
        refused.add(row.id)
        for (const issue of line.issues) {
          issues.push({
            subject_type: "listing",
            subject_id: row.variant_id,
            trigger: "stock_price_failed",
            issue,
          })
        }
      }
    }
    outcome.refused += refused.size
    await settle(container, channel, ref, listings, refused)
    await reportIssues(container, channel, issues, at)
  }
  return outcome
}

interface BatchRow {
  id: string
  variant_id: string
  remote_key: string | null
  stock_batch_ref: string | null
  stock_sent_at: Date | string | null
  stock_price_hash: string | null
  last_sent_price: unknown
  stock_prev_stock: number | null
  stock_prev_price: unknown
}

/**
 * A batch's lines let go (PR #645 verification): a refused line gets back
 * what stood before it (its last stock and price: the next 0 or price
 * goes from the price really in force) and is not sent again on its own;
 * an accepted line's price enters the history on the day it was sent.
 */
async function settle(
  container: Container,
  channel: MarketplaceChannelName,
  ref: string,
  listings: readonly BatchRow[],
  refused: ReadonlySet<string>
): Promise<void> {
  const cleared = { stock_batch_ref: null, stock_prev_stock: null, stock_prev_price: null }
  // Only the lines still in this batch: one a newer batch took keeps it (PR #655 low)
  const settled = new Set(
    await marketplaceOf(container).settleStockBatch(
      ref,
      listings.map((row) =>
        refused.has(row.id)
          ? {
              id: row.id,
              ...cleared,
              // Not sent again on its own: when its values change, or from "tekrar dene"
              stock_price_hash: refusedHash(row.stock_price_hash),
              last_sent_stock: row.stock_prev_stock,
              last_sent_price: storedKurus(row.stock_prev_price),
            }
          : { id: row.id, ...cleared }
      )
    )
  )
  await recordPricesInForce(
    container,
    channel,
    listings.flatMap((row) => {
      const price = storedKurus(row.last_sent_price)
      if (!settled.has(row.id) || refused.has(row.id) || price === null || !row.stock_sent_at) {
        return []
      }
      return [
        {
          listing_id: row.id,
          day: turkeyDay(new Date(row.stock_sent_at)),
          price,
          before: storedKurus(row.stock_prev_price),
        },
      ]
    })
  )
}
