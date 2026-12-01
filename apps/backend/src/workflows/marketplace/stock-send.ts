import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { issueOf } from "../../lib/marketplaces/issues"
import type { PriceHistoryDay } from "../../lib/marketplaces/price-reference"
import { historyAfterSend } from "../../lib/marketplaces/price-reference"
import { refusedHash } from "../../lib/marketplaces/stock-price"
import type { StockPriceValues } from "../../lib/marketplaces/stock-price"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import type { StockListing } from "./stock-data"

type Container = Pick<MedusaContainer, "resolve">

const MARKET = { market: DEFAULT_MARKET }

/** Lines a call at most (Trendyol 1000). */
export const STOCK_BATCH_SIZE = 1000

/** The codes a stock-price send clears on the listing when it goes through. */
export const STOCK_ISSUE_CODES = [
  "no_try_price",
  "inventory_untracked",
  "price_out_of_range",
  "price_reference_capped",
] as const

export interface Outgoing {
  listing: StockListing
  values: StockPriceValues
  hash: string
  capped: { desired: number; reference: number | null } | null
  /** A problem stops the listing: this is its 0, and its issue stays open (review O2). */
  problem?: boolean
}

export interface SendContext {
  container: Container
  channel: MarketplaceChannelName
  adapter: MarketplaceAdapter
  at: Date
  today: string
  /** The listings' history rows read for the run (today's row is updated in place). */
  history: Map<string, PriceHistoryDay[]>
  /** Epoch ms: no batch is started after it (review D3: the stock key is held fifteen minutes). */
  deadline?: number
}

/**
 * Sends the lines in batches (pazaryeri.md §6 `syncStockPriceWorkflow`):
 * the marketplace call first, then our rows. The call cannot be taken back
 * on the marketplace; it is idempotent instead: a line's hash is written
 * only after its batch was accepted, so a run that fails after the call
 * sends the same body again (Trendyol's 15-minute repeat reads as
 * `already_sent`, a success). The batch's per-line result is read later
 * (`stock-batches.ts`): a refused line's hash is cleared there.
 */
export async function sendLines(
  ctx: SendContext,
  lines: readonly Outgoing[]
): Promise<{ sent: number; failed: number; deferred: number }> {
  const push = ctx.adapter.pushStockPrice?.bind(ctx.adapter)
  if (!push || lines.length === 0) {
    return { sent: 0, failed: 0, deferred: 0 }
  }
  let sent = 0
  let failed = 0
  let deferred = 0
  for (let start = 0; start < lines.length; start += STOCK_BATCH_SIZE) {
    if (ctx.deadline !== undefined && Date.now() > ctx.deadline) {
      // Unsent lines keep their old hash: the next run sends them
      deferred = lines.length - start
      break
    }
    const chunk = lines.slice(start, start + STOCK_BATCH_SIZE)
    let result
    try {
      result = await push(
        MARKET,
        chunk.map((line) => ({ key: line.listing.remote_key, ...line.values }))
      )
    } catch (error) {
      await noteCallFailed(ctx.container, ctx.channel, error, ctx.at)
      const issue = issueOf(error)
      // A busy or down marketplace is tried again next run; the sync's age shows it (standard §3)
      if (!issue.transient) {
        await reportIssues(
          ctx.container,
          ctx.channel,
          [{ subject_type: "job", subject_id: "stock", trigger: "stock_price_failed", issue }],
          ctx.at
        )
      }
      throw error
    }
    await noteCallWorked(ctx.container, ctx.channel, ctx.at)
    if (start === 0) {
      await marketplaceOf(ctx.container).resolveIssues(
        ctx.channel,
        { subject_type: "job", subject_id: "stock" },
        ctx.at
      )
    }
    const refused = new Map(result.failed.map((line) => [line.key, line.issue]))
    const issues: IssueInput[] = []
    const accepted: Outgoing[] = []
    for (const line of chunk) {
      const issue = refused.get(line.listing.remote_key)
      if (issue) {
        issues.push({
          subject_type: "listing",
          subject_id: line.listing.variant_id,
          trigger: "stock_price_failed",
          issue,
        })
      } else {
        accepted.push(line)
      }
    }
    failed += issues.length
    sent += accepted.length
    await reportIssues(ctx.container, ctx.channel, issues, ctx.at)
    const refusedLines = chunk.filter((line) => refused.has(line.listing.remote_key))
    if (refusedLines.length > 0) {
      await marketplaceOf(ctx.container).updateMarketplaceListings(
        refusedLines.map((line) => ({
          id: line.listing.id,
          stock_price_hash: refusedHash(line.hash),
        }))
      )
    }
    await recordSent(ctx, accepted, result.alreadySent ? null : result.ref)
  }
  return { sent, failed, deferred }
}

/** The accepted lines' hashes, last values and awaited batch; today's price history. */
async function recordSent(
  ctx: SendContext,
  lines: readonly Outgoing[],
  ref: string | null
): Promise<void> {
  if (lines.length === 0) {
    return
  }
  const marketplace = marketplaceOf(ctx.container)
  await marketplace.updateMarketplaceListings(
    lines.map((line) => ({
      id: line.listing.id,
      stock_price_hash: line.hash,
      last_sent_stock: line.values.quantity,
      last_sent_price: line.values.salePrice,
      currency: line.values.currency,
      stock_batch_ref: ref,
      stock_sent_at: ctx.at,
    }))
  )
  const creates: Record<string, unknown>[] = []
  const updates: Record<string, unknown>[] = []
  for (const line of lines) {
    const rows = ctx.history.get(line.listing.id) ?? []
    const index = rows.findIndex((row) => row.day === ctx.today)
    const before = index >= 0 ? rows[index] : undefined
    const next = historyAfterSend(
      before,
      ctx.today,
      line.values.salePrice,
      line.listing.last_sent_price
    )
    if (before && (before.min_price !== next.min_price || before.last_price !== next.last_price)) {
      updates.push({ listing_id: line.listing.id, ...next })
    } else if (!before) {
      creates.push({ channel: ctx.channel, ...MARKET, listing_id: line.listing.id, ...next })
    }
    if (index >= 0) {
      rows[index] = next
    } else {
      rows.push(next)
    }
    ctx.history.set(line.listing.id, rows)
  }
  if (creates.length > 0) {
    await marketplace.createMarketplacePriceHistories(creates as never)
  }
  for (const update of updates) {
    await marketplace.updateMarketplacePriceHistories({
      selector: {
        channel: ctx.channel,
        market: DEFAULT_MARKET,
        listing_id: update["listing_id"],
        day: ctx.today,
      },
      data: { min_price: update["min_price"], last_price: update["last_price"] },
    } as never)
  }
  // What went through clears what kept it from going, and a cap no longer there
  const ids = (capped: boolean) =>
    lines
      .filter((line) => !line.problem && (line.capped !== null) === capped)
      .map((line) => line.listing.variant_id)
  await marketplace.resolveIssues(
    ctx.channel,
    { subject_type: "listing", subject_ids: ids(false), codes: [...STOCK_ISSUE_CODES] },
    ctx.at
  )
  await marketplace.resolveIssues(
    ctx.channel,
    {
      subject_type: "listing",
      subject_ids: ids(true),
      codes: STOCK_ISSUE_CODES.filter((code) => code !== "price_reference_capped"),
    },
    ctx.at
  )
  await recordCaps(ctx, lines)
}

/**
 * The discount cut to the ten-day lowest (`price_reference_capped`): kept
 * on the Issues tab as a warning, never rung (a legal cap working is not
 * a failure; the shop sees why the discount shows smaller).
 */
async function recordCaps(ctx: SendContext, lines: readonly Outgoing[]): Promise<void> {
  const capped = lines.filter((line) => line.capped)
  if (capped.length === 0) {
    return
  }
  await marketplaceOf(ctx.container).recordIssues(
    ctx.channel,
    capped.map((line) => ({
      subject_type: "listing" as const,
      subject_id: line.listing.variant_id,
      trigger: "price_reference_capped" as const,
      issue: {
        code: "price_reference_capped" as const,
        transient: false,
        // Our own numbers, kuruş: what we would show and the ten-day lowest
        text: `${String(line.capped?.desired)} > ${String(line.capped?.reference ?? "-")}`,
        field: "price",
        severity: "warning" as const,
      },
    })),
    ctx.at
  )
}
