import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import type { RemoteClaim } from "../../lib/marketplaces/claims"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import {
  CLAIM_FIELDS,
  OPEN_CLAIM_STATUSES,
  claimItemsOf,
  claimRemoteFields,
  nextClaimStatus,
  withoutBuyer,
} from "./claims-rows"
import type { ClaimRow, ClaimStatus } from "./claims-rows"
import { alertClaims } from "./issues"
import { reportSkippedRows } from "./sync-progress"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The marketplace's claims read into `marketplace_claim` (T-P8; pazaryeri.md
 * §6 `syncClaimsWorkflow`): the claims of the window, then the rows not
 * final yet read again by their id (a claim's later change, the 48-hour
 * acceptance after its deadline). Each claim's status moves conditionally
 * (`moveClaim`): a decision the shop just made is not overwritten. New
 * claims ring the bell once (`claim_new`). A read cut short (a page that
 * failed, a window the marketplace truncates past our pages) throws after
 * what was read is kept, so the run is not noted a success and the next
 * one reads the window again (checklist #5).
 */

const HOUR_MS = 60 * 60 * 1000
export const CLAIM_FIRST_LOOKBACK_MS = 14 * 24 * HOUR_MS
export const CLAIM_OVERLAP_MS = HOUR_MS
const REREAD_TAKE = 20
const MAX_PAGES = 50

export interface ClaimContext {
  container: Container
  channel: MarketplaceChannelName
  at: Date
}

/** The order rows and Medusa lines a claim binds to, by its order number. */
async function bindingOf(context: ClaimContext, claim: RemoteClaim) {
  const marketplace = marketplaceOf(context.container)
  const [order] = await marketplace.listMarketplaceOrders(
    {
      channel: context.channel,
      market: DEFAULT_MARKET,
      remote_order_number: claim.remoteOrderNumber,
    },
    { select: ["id", "order_id"], take: 1 }
  )
  const lineIds = [...new Set(claim.items.map((item) => item.remoteLineId))]
  const lines =
    lineIds.length > 0
      ? await marketplace.listMarketplaceOrderLines(
          { channel: context.channel, market: DEFAULT_MARKET, remote_line_id: lineIds },
          { select: ["remote_line_id", "line_item_id"] }
        )
      : []
  const lineItems = new Map(
    lines.flatMap((line) =>
      line.line_item_id ? [[line.remote_line_id, line.line_item_id] as const] : []
    )
  )
  return { order: order ?? null, lineItems }
}

/** One claim written; true when it is new. */
export async function applyClaim(context: ClaimContext, claim: RemoteClaim): Promise<boolean> {
  const marketplace = marketplaceOf(context.container)
  const [row] = (await marketplace.listMarketplaceClaims(
    { channel: context.channel, market: DEFAULT_MARKET, remote_claim_id: claim.remoteClaimId },
    { select: [...CLAIM_FIELDS], take: 1 }
  )) as unknown as ClaimRow[]
  const { order, lineItems } = await bindingOf(context, claim)
  // An erased buyer's note is not written again (security review O1)
  const read = claimItemsOf(claim, lineItems)
  const items = row?.erased_at ? withoutBuyer(read) : read
  const { stage, fields } = claimRemoteFields(claim, items, row ?? null, context.at)
  const status = nextClaimStatus(row?.status ?? null, stage)
  if (!row) {
    await marketplace.createMarketplaceClaims({
      channel: context.channel,
      market: DEFAULT_MARKET,
      remote_claim_id: claim.remoteClaimId,
      remote_order_number: claim.remoteOrderNumber,
      marketplace_order_id: order?.id ?? null,
      order_id: order?.order_id ?? null,
      status,
      claimed_at: claim.claimedAt,
      record_state: status === "approved" ? "pending" : null,
      ...fields,
    })
    return true
  }
  await marketplace.updateMarketplaceClaims({
    id: row.id,
    ...fields,
    marketplace_order_id: row.marketplace_order_id ?? order?.id ?? null,
    order_id: row.order_id ?? order?.order_id ?? null,
  })
  // Always: the move also touches the row, so the oldest-read rows come first next run
  await moveTo(context, row, status)
  return false
}

/** The status move after the marketplace, only from the status read. */
async function moveTo(context: ClaimContext, row: ClaimRow, status: ClaimStatus): Promise<void> {
  const changes: Record<string, unknown> = { status }
  if (status === row.status) {
    await marketplaceOf(context.container).moveClaim(row.id, [row.status], changes)
    return
  }
  if (status === "approved" && row.record_state === null) {
    changes["record_state"] = "pending"
    changes["record_attempts"] = 0
  }
  if (row.status === "approving" || row.status === "rejecting") {
    changes["decision_retry_after"] = null
    changes["decision_error"] = null
  }
  const moved = await marketplaceOf(context.container).moveClaim(row.id, [row.status], changes)
  if (!moved) {
    logger.info({ event: "marketplaces.claim_move_raced", channel: context.channel })
  }
}

export interface ClaimReadResult {
  read: number
  created: number
  complete: boolean
}

/** The window's claims, then the open rows again. */
export async function syncClaims(
  context: ClaimContext,
  adapter: MarketplaceAdapter,
  lastSuccess: Date | null
): Promise<ClaimReadResult> {
  const result: ClaimReadResult = { read: 0, created: 0, complete: true }
  if (!adapter.fetchClaims) {
    return result
  }
  const market = { market: DEFAULT_MARKET }
  const oldest = context.at.getTime() - CLAIM_FIRST_LOOKBACK_MS
  let since = new Date(Math.max(oldest, (lastSuccess?.getTime() ?? oldest) - CLAIM_OVERLAP_MS))
  const seen = new Set<string>()
  let skipped = 0
  for (let windows = 0; windows < 4 && since < context.at; windows += 1) {
    let cursor: string | undefined
    let truncated: boolean
    let pages = 0
    do {
      const page = await adapter.fetchClaims(market, {
        since,
        until: context.at,
        ...(cursor ? { cursor } : {}),
      })
      for (const claim of page.items) {
        seen.add(claim.remoteClaimId)
        result.read += 1
        try {
          if (await applyClaim(context, claim)) {
            result.created += 1
          }
        } catch (error) {
          result.complete = false
          logger.warn({
            event: "marketplaces.claim_apply_failed",
            channel: context.channel,
            err: errorSummary(error),
          })
        }
      }
      skipped += page.skipped ?? 0
      cursor = page.cursor
      truncated = page.truncated
      pages += 1
    } while (cursor && pages < MAX_PAGES)
    if (cursor) {
      result.complete = false
      break
    }
    if (!truncated) {
      since = context.at
      break
    }
    // The marketplace cut the window (Trendyol: two weeks): the next part
    since = new Date(Math.min(context.at.getTime(), since.getTime() + 14 * 24 * HOUR_MS))
  }
  if (since < context.at) {
    result.complete = false
  }
  await rereadOpen(context, adapter, seen, result)
  // An undated or odd claim is not taken; said once a run (T-P8 follow-up)
  await reportSkippedRows(context.container, context.channel, "claims", skipped, context.at)
  await alertClaims(context.container, context.channel, "claim_new", result.created, context.at)
  return result
}

async function rereadOpen(
  context: ClaimContext,
  adapter: MarketplaceAdapter,
  seen: ReadonlySet<string>,
  result: ClaimReadResult
): Promise<void> {
  if (!adapter.getClaim) {
    return
  }
  const rows = (await marketplaceOf(context.container).listMarketplaceClaims(
    { channel: context.channel, market: DEFAULT_MARKET, status: [...OPEN_CLAIM_STATUSES] },
    {
      select: ["id", "remote_claim_id"],
      take: REREAD_TAKE + seen.size,
      order: { updated_at: "ASC" },
    }
  )) as { id: string; remote_claim_id: string }[]
  let read = 0
  for (const row of rows) {
    if (seen.has(row.remote_claim_id) || read >= REREAD_TAKE) {
      continue
    }
    read += 1
    try {
      const claim = await adapter.getClaim({ market: DEFAULT_MARKET }, row.remote_claim_id)
      if (claim) {
        await applyClaim(context, claim)
      } else {
        // The marketplace no longer answers it by its id: closed, so the list moves on
        await marketplaceOf(context.container).moveClaim(row.id, OPEN_CLAIM_STATUSES, {
          status: "closed",
          remote_status: "NotFound",
        })
      }
    } catch (error) {
      result.complete = false
      logger.warn({
        event: "marketplaces.claim_reread_failed",
        channel: context.channel,
        err: errorSummary(error),
      })
    }
  }
}
