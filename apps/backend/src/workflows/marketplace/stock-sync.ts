import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import { dayBefore, HISTORY_KEEP_DAYS, turkeyDay } from "../../lib/marketplaces/price-reference"
import { planListing } from "../../lib/marketplaces/stock-plan"
import { issueHash, refusedHash, STOCK_STATUSES } from "../../lib/marketplaces/stock-price"

/** `issueHash`'s prefix: the hash a listing keeps while a problem of the sync's stops it. */
const ISSUE_HASH_PREFIX = issueHash("")
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { reportIssues } from "./issues"
import { listingSettings, marketplaceOf } from "./listings-context"
import { ensureSalesChannel } from "./orders-channel"
import { historyOf, stockListingsPage, variantFacts } from "./stock-data"
import { closeLeftStockIssues, closeQuietStockIssues } from "./stock-issues-close"
import { dropKeptPrices, keptDropOf } from "./stock-kept"
import type { KeptDrop } from "./stock-kept"
import { sendLines } from "./stock-send"
import type { Outgoing } from "./stock-send"

type Container = Pick<MedusaContainer, "resolve">

/** Listings read a page. */
const PAGE = 500

export interface StockSyncResult {
  sent: number
  failed: number
  unchanged: number
  /** Not sent: no lira price, stock untracked, the rule came to nothing. */
  invalid: number
  capped: number
  /** Lines left past the send budget: the next run sends them. */
  deferred: number
}

/**
 * The channel's stock and price, the changed lines only (pazaryeri.md §5,
 * §6 `syncStockPriceWorkflow`; the caller holds the stock key and has read
 * the orders first). Every listing that takes stock is planned from today's
 * numbers; a line whose hash is what was last sent is skipped; the rest go
 * in batches (`stock-send.ts`). `zero`: every line at 0 (a paused channel's
 * single zeroing, adr/0092 §7).
 */
export async function syncStockPrice(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  options: { zero?: boolean; at?: Date; deadline?: number } = {}
): Promise<StockSyncResult> {
  const at = options.at ?? new Date()
  const today = turkeyDay(at)
  const result: StockSyncResult = {
    sent: 0,
    failed: 0,
    unchanged: 0,
    invalid: 0,
    capped: 0,
    deferred: 0,
  }
  if (!adapter.pushStockPrice) {
    return result
  }
  const capabilities = adapter.capabilities({ market: DEFAULT_MARKET })
  const currency = capabilities.currencies[0] ?? "TRY"
  const settings = await listingSettings(container, channel)
  const sales = await ensureSalesChannel(container, channel)
  const marketplace = marketplaceOf(container)
  const outgoing: Outgoing[] = []
  const issues: IssueInput[] = []
  const marks: { id: string; stock_price_hash: string | null }[] = []
  const drops: KeptDrop[] = []
  const quiet: string[] = []
  let after: string | null = null
  for (;;) {
    const page = await stockListingsPage(container, channel, STOCK_STATUSES, after, PAGE)
    if (page.length === 0) {
      break
    }
    after = page[page.length - 1]?.id ?? null
    const facts = await variantFacts(
      container,
      [...new Set(page.map((row) => row.variant_id))],
      sales.sales_channel_id
    )
    const pageHistory = await historyOf(
      container,
      channel,
      page.map((row) => row.id),
      today
    )
    for (const listing of page) {
      const rows = pageHistory.get(listing.id) ?? []
      const plan = planListing({
        listing,
        variant: facts.get(listing.variant_id),
        settings,
        history: rows,
        today,
        maxStock: capabilities.maxStock,
        currency,
        zero: options.zero === true,
      })
      const drop = keptDropOf(listing, today)
      if (drop) {
        drops.push(drop)
      }
      if (!plan.ok) {
        if (!plan.issue) {
          // Nothing to send and nothing wrong: what the sync raised for it before is over (O4)
          quiet.push(listing.variant_id)
          if (listing.stock_price_hash?.startsWith(ISSUE_HASH_PREFIX)) {
            marks.push({ id: listing.id, stock_price_hash: null })
          }
          continue
        }
        result.invalid++
        const mark = issueHash(plan.issue.code)
        if (listing.stock_price_hash !== mark) {
          issues.push({
            subject_type: "listing",
            subject_id: listing.variant_id,
            trigger: "stock_price_failed",
            issue: plan.issue,
          })
          marks.push({ id: listing.id, stock_price_hash: mark })
        }
        continue
      }
      if (plan.issue) {
        result.invalid++
      }
      if (
        plan.hash === listing.stock_price_hash ||
        // A refused 0 is tried again while zeroing: the stock must come off (PR #645 verification)
        (options.zero !== true && refusedHash(plan.hash) === listing.stock_price_hash)
      ) {
        result.unchanged++
        continue
      }
      if (plan.capped) {
        result.capped++
      }
      if (plan.issue) {
        // Its 0 goes out, its problem is told once (the line's hash keeps it from coming again)
        issues.push({
          subject_type: "listing",
          subject_id: listing.variant_id,
          trigger: "stock_price_failed",
          issue: plan.issue,
        })
      }
      outgoing.push({
        listing,
        values: plan.values,
        hash: plan.hash,
        capped: plan.capped,
        problem: plan.issue !== undefined,
      })
    }
    if (page.length < PAGE) {
      break
    }
  }
  if (marks.length > 0) {
    await marketplace.updateMarketplaceListings(marks)
  }
  await dropKeptPrices(container, channel, drops)
  await reportIssues(container, channel, issues, at)
  await closeQuietStockIssues(container, channel, quiet, at)
  await closeLeftStockIssues(container, channel, at)
  const sent = await sendLines(
    {
      container,
      channel,
      adapter,
      at,
      today,
      ...(options.deadline === undefined ? {} : { deadline: options.deadline }),
    },
    outgoing
  )
  result.sent = sent.sent
  result.failed = sent.failed
  result.deferred = sent.deferred
  await dropOldHistory(container, channel, today)
  return result
}

/** History past forty days is no reference any more. */
async function dropOldHistory(
  container: Container,
  channel: MarketplaceChannelName,
  today: string
): Promise<void> {
  const marketplace = marketplaceOf(container)
  const old = await marketplace.listMarketplacePriceHistories(
    { channel, market: DEFAULT_MARKET, day: { $lt: dayBefore(today, HISTORY_KEEP_DAYS) } },
    { select: ["id"], take: 1000 }
  )
  if (old.length > 0) {
    await marketplace.deleteMarketplacePriceHistories(old.map((row) => row.id))
  }
}
