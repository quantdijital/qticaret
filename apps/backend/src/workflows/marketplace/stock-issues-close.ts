import type { MedusaContainer } from "@medusajs/framework/types"
import { issueHash, STOCK_STATUSES } from "../../lib/marketplaces/stock-price"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import { STOCK_ISSUE_CODES } from "./stock-send"

type Container = Pick<MedusaContainer, "resolve">

/** The kinds the stock sync raises its own listing issues under (`stock-sync.ts`, `stock-send.ts`). */
const STOCK_TRIGGERS = ["stock_price_failed", "price_reference_capped"]

/** The hash a listing keeps while a problem of the sync's stops it (`stock-sync.ts`). */
const ISSUE_PREFIX = issueHash("")

/** Open stock issues read a run at most; the rest close on the next. */
const OPEN_PAGE = 1000

/**
 * A listing's stock problems once nothing of the stock sync's stands for
 * it (PR #690 review O4): the plan had nothing to send and nothing wrong
 * (`issue: null`). Closed by the sync itself; a content send does not
 * close them (walk defect 4).
 */
export async function closeQuietStockIssues(
  container: Container,
  channel: MarketplaceChannelName,
  variantIds: readonly string[],
  at: Date
): Promise<void> {
  if (variantIds.length === 0) {
    return
  }
  await marketplaceOf(container).resolveIssues(
    channel,
    { subject_type: "listing", subject_ids: [...variantIds], codes: [...STOCK_ISSUE_CODES] },
    at
  )
}

/**
 * The stock sync's own issues on listings that left the stock statuses
 * (rejected, error, draft, delisted, or gone): the sync no longer plans
 * them, so it closes what it raised for them (review O4). An issue the
 * content send's pre-send check raised (`listing_invalid`) is left to it.
 */
export async function closeLeftStockIssues(
  container: Container,
  channel: MarketplaceChannelName,
  at: Date
): Promise<void> {
  const marketplace = marketplaceOf(container)
  const open = await marketplace.listMarketplaceIssues(
    {
      channel,
      market: DEFAULT_MARKET,
      subject_type: "listing",
      code: [...STOCK_ISSUE_CODES],
      trigger_type: STOCK_TRIGGERS,
      resolved_at: null,
    },
    { select: ["subject_id", "code"], take: OPEN_PAGE }
  )
  if (open.length === 0) {
    return
  }
  const variants = [...new Set(open.map((issue) => issue.subject_id))]
  const rows = await marketplace.listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, variant_id: variants },
    { select: ["id", "variant_id", "status", "remote_key", "stock_price_hash"], take: null }
  )
  const planned = new Set(
    rows
      .filter(
        (row) =>
          row.remote_key !== null && (STOCK_STATUSES as readonly string[]).includes(row.status)
      )
      .map((row) => row.variant_id)
  )
  // Its `issue:` mark goes with the issue: back in the stock statuses with the cause still
  // there, the next run sees no mark and opens the issue again (verification ORTA-1)
  const leftIds = new Set(open.map((issue) => issue.subject_id).filter((id) => !planned.has(id)))
  const unmark = rows
    .filter((row) => leftIds.has(row.variant_id) && row.stock_price_hash?.startsWith(ISSUE_PREFIX))
    .map((row) => ({ id: row.id, stock_price_hash: null }))
  if (unmark.length > 0) {
    await marketplace.updateMarketplaceListings(unmark)
  }
  for (const code of STOCK_ISSUE_CODES) {
    const left = open
      .filter((issue) => issue.code === code && !planned.has(issue.subject_id))
      .map((issue) => issue.subject_id)
    if (left.length > 0) {
      await marketplace.resolveIssues(
        channel,
        { subject_type: "listing", subject_ids: left, codes: [code] },
        at
      )
    }
  }
}
