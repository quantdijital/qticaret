import { logger } from "../../lib/logging"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { recordReadiness } from "./claims-return"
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
 * go (`skipped`, said in the log): its order never came.
 */

const TAKE = 20
export const UNBOUND_GIVE_UP_MS = 30 * 24 * 60 * 60 * 1000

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
  const missing = [
    ...new Set(row.items.filter((item) => !item.line_item_id).map((item) => item.remote_line_id)),
  ]
  const lines =
    missing.length > 0
      ? await marketplace.listMarketplaceOrderLines(
          { channel: context.channel, market: DEFAULT_MARKET, remote_line_id: missing },
          { select: ["remote_line_id", "line_item_id"] }
        )
      : []
  const found = new Map(
    lines.flatMap((line) =>
      line.line_item_id ? [[line.remote_line_id, line.line_item_id] as const] : []
    )
  )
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
    await marketplace.moveClaim(row.id, ["approved"], {
      record_state: old ? "skipped" : "unbound",
    })
    if (old) {
      logger.warn({ event: "marketplaces.claim_unbound_given_up", channel: context.channel })
    }
  }
  return ready
}
