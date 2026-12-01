import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { BATCH_RESULT_TTL_MS } from "../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { refusedHash } from "../../lib/marketplaces/stock-price"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/** Batches read a run at most. */
const BATCHES_A_RUN = 20

/**
 * The stock-price batches' per-line results (T-P4, the `batchRequestId`
 * a send left on its listings): a refused line's hash is cleared (the next
 * run sends it again) and its reasons are a `stock_price_failed` issue with
 * the marketplace's words; an accepted line just lets go of the batch. A
 * batch past the marketplace's four hours is let go unread: the listings
 * reconcile reads the remote stock and price and clears a differing hash.
 * A read that fails leaves the batch for the next run.
 */
export async function readStockBatches(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  at: Date = new Date()
): Promise<void> {
  if (!adapter.pollStockPrice) {
    return
  }
  const marketplace = marketplaceOf(container)
  const rows = await marketplace.listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, stock_batch_ref: { $ne: null } },
    {
      select: [
        "id",
        "variant_id",
        "remote_key",
        "stock_batch_ref",
        "stock_sent_at",
        "stock_price_hash",
      ],
      take: 5000,
    }
  )
  const byRef = new Map<string, typeof rows>()
  for (const row of rows) {
    const ref = row.stock_batch_ref ?? ""
    byRef.set(ref, [...(byRef.get(ref) ?? []), row])
  }
  let read = 0
  for (const [ref, listings] of byRef) {
    const sentAt = Math.min(
      ...listings.map((row) => (row.stock_sent_at ? new Date(row.stock_sent_at).getTime() : 0))
    )
    if (at.getTime() - sentAt > BATCH_RESULT_TTL_MS) {
      await marketplace.updateMarketplaceListings(
        listings.map((row) => ({ id: row.id, stock_batch_ref: null }))
      )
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
    await marketplace.updateMarketplaceListings(
      listings.map((row) => {
        const outcome = outcomes.get(row.remote_key ?? "")
        if (outcome && !outcome.ok) {
          for (const issue of outcome.issues) {
            issues.push({
              subject_type: "listing",
              subject_id: row.variant_id,
              trigger: "stock_price_failed",
              issue,
            })
          }
          // Not sent again on its own: when its values change, or from "tekrar dene"
          return {
            id: row.id,
            stock_batch_ref: null,
            stock_price_hash: refusedHash(row.stock_price_hash ?? null),
          }
        }
        return { id: row.id, stock_batch_ref: null }
      })
    )
    await reportIssues(container, channel, issues, at)
  }
}
