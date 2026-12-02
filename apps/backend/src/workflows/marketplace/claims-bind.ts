import { logger } from "../../lib/logging"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { recordReadiness } from "./claims-return"
import { reportIssues } from "./issues"
import { CLAIM_FIELDS } from "./claims-rows"
import type { ClaimItemRow, ClaimRow } from "./claims-rows"
import type { ClaimContext } from "./claims-sync"
import { marketplaceOf } from "./listings-context"

/**
 * An approved claim whose order (or an accepted unit's line) was not
 * imported when it was read waits as `unbound` (T-P8 follow-up), never
 * dropped: each run binds it again from our own rows (no marketplace
 * call), and once its order and lines are there it goes `pending` and is
 * recorded like any other. One that stays unbound past thirty days is let
 * go (`skipped`, logged and raised once as an issue on its order): its
 * order never came.
 */

const TAKE = 20
export const UNBOUND_GIVE_UP_MS = 30 * 24 * 60 * 60 * 1000

/**
 * The Medusa lines of the claim's units not bound yet, only from the
 * claim's own order's packages (PR #655 low): a remote line id met on
 * another order's package is not taken, it is said in the log. No order,
 * no lines.
 */
async function linesOfOrder(
  context: ClaimContext,
  row: ClaimRow,
  marketplaceOrderId: string | null
): Promise<Map<string, string>> {
  const missing = [
    ...new Set(row.items.filter((item) => !item.line_item_id).map((item) => item.remote_line_id)),
  ]
  if (missing.length === 0 || !marketplaceOrderId) {
    return new Map()
  }
  const marketplace = marketplaceOf(context.container)
  const lines = await marketplace.listMarketplaceOrderLines(
    { channel: context.channel, market: DEFAULT_MARKET, remote_line_id: missing },
    { select: ["remote_line_id", "line_item_id", "marketplace_package_id"] }
  )
  if (lines.length === 0) {
    return new Map()
  }
  const packages = await marketplace.listMarketplacePackages(
    { id: [...new Set(lines.map((line) => line.marketplace_package_id))] },
    { select: ["id", "marketplace_order_id"] }
  )
  const ours = new Set(
    packages.flatMap((pkg) => (pkg.marketplace_order_id === marketplaceOrderId ? [pkg.id] : []))
  )
  const found = new Map<string, string>()
  let mismatched = 0
  for (const line of lines) {
    if (!ours.has(line.marketplace_package_id)) {
      mismatched += 1
      continue
    }
    if (line.line_item_id) {
      found.set(line.remote_line_id, line.line_item_id)
    }
  }
  if (mismatched > 0) {
    logger.warn({
      event: "marketplaces.claim_line_other_order",
      channel: context.channel,
      count: mismatched,
    })
  }
  return found
}

/** The row's order and its units' lines as our rows have them now. */
async function boundNow(
  context: ClaimContext,
  row: ClaimRow
): Promise<{
  order_id: string | null
  marketplace_order_id: string | null
  items: ClaimItemRow[]
}> {
  const marketplace = marketplaceOf(context.container)
  const [order]: ({ id: string | null; order_id: string | null } | undefined)[] = row.order_id
    ? [{ id: row.marketplace_order_id, order_id: row.order_id }]
    : await marketplace.listMarketplaceOrders(
        {
          channel: context.channel,
          market: DEFAULT_MARKET,
          remote_order_number: row.remote_order_number,
        },
        { select: ["id", "order_id"], take: 1 }
      )
  const found = await linesOfOrder(context, row, order?.id ?? null)
  return {
    order_id: order?.order_id ?? null,
    marketplace_order_id: order?.id ?? null,
    items: row.items.map((item) =>
      item.line_item_id ? item : { ...item, line_item_id: found.get(item.remote_line_id) ?? null }
    ),
  }
}

/** The channel's unbound approved claims bound again; the number made ready. */
export async function bindUnboundClaims(context: ClaimContext): Promise<number> {
  const marketplace = marketplaceOf(context.container)
  const rows = (await marketplace.listMarketplaceClaims(
    {
      channel: context.channel,
      market: DEFAULT_MARKET,
      status: "approved",
      record_state: "unbound",
    },
    { select: [...CLAIM_FIELDS], take: TAKE, order: { updated_at: "ASC" } }
  )) as unknown as ClaimRow[]
  let ready = 0
  for (const row of rows) {
    const bound = await boundNow(context, row)
    const next = { ...row, ...bound }
    if (recordReadiness(next) === "ready") {
      await marketplace.updateMarketplaceClaims({
        id: row.id,
        order_id: bound.order_id,
        marketplace_order_id: bound.marketplace_order_id,
        items: bound.items as unknown as Record<string, unknown>,
      })
      await marketplace.moveClaim(row.id, ["approved"], {
        record_state: "pending",
        record_attempts: 0,
        record_retry_after: null,
        record_error: null,
      })
      ready += 1
      continue
    }
    const old = context.at.getTime() - new Date(row.claimed_at).getTime() > UNBOUND_GIVE_UP_MS
    // Touched either way, so the oldest-looked-at come first next run
    const moved = await marketplace.moveClaim(row.id, ["approved"], {
      record_state: old ? "skipped" : "unbound",
    })
    if (old && moved) {
      logger.warn({ event: "marketplaces.claim_unbound_given_up", channel: context.channel })
      // Told once: the row leaves `unbound` here, and the issue is one per order and code
      await reportIssues(
        context.container,
        context.channel,
        [
          {
            subject_type: "order",
            subject_id: row.remote_order_number,
            trigger: "order_import_failed",
            issue: {
              code: "state_conflict",
              transient: false,
              text: "Onaylanan iade 30 gün içinde siparişe bağlanamadı; iadeyi elle işleyin",
              severity: "warning",
            },
          },
        ],
        context.at
      )
    }
  }
  return ready
}
