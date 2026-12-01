import type { MedusaContainer } from "@medusajs/framework/types"
import { cancelOrderWorkflow } from "@medusajs/medusa/core-flows"
import { errorSummary, logger } from "../../lib/logging"
import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import { CLOSED_STAGES, PICKED_STAGES } from "../../lib/marketplaces/stages"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { reportIssues } from "./issues"
import { marketplaceOf } from "./listings-context"
import { ensureSalesChannel } from "./orders-channel"
import { importOrder, listingsFor, orderIssue } from "./orders-import"
import type { OrderContext } from "./orders-import"
import { lineRowsOf, packageRowsOf, releaseLine, writePackages } from "./orders-rows"
import type { OrderRow } from "./orders-rows"
import { reserveLines } from "./steps/reserve-lines"

/**
 * One marketplace order's packages as read now, applied (pazaryeri.md §5,
 * §6 `applyPackageChangeWorkflow`). One order per remote order number,
 * whatever its packages do: a split moves lines, a cancel lets their units
 * go, an awaiting package is only a hold (a reservation without an order,
 * adr/0092 §3) until it is created. Runs under the channel's orders key.
 */

const isLive = (pkg: RemoteOrder) => pkg.stage !== "awaiting" && !CLOSED_STAGES.has(pkg.stage)

async function orderRowOf(context: OrderContext, number: string): Promise<OrderRow | null> {
  const [row] = await marketplaceOf(context.container).listMarketplaceOrders(
    { channel: context.channel, market: DEFAULT_MARKET, remote_order_number: number },
    { take: 1, select: ["id", "remote_order_number", "order_id", "state"] }
  )
  return (row as OrderRow | undefined) ?? null
}

async function claimRow(
  context: OrderContext,
  packages: readonly RemoteOrder[],
  state: OrderRow["state"]
): Promise<OrderRow> {
  const [first] = packages
  if (!first) {
    throw new Error("marketplaces: an order without packages")
  }
  const row = await marketplaceOf(context.container).createMarketplaceOrders({
    channel: context.channel,
    market: DEFAULT_MARKET,
    remote_order_number: first.remoteOrderNumber,
    state,
    currency: first.currency,
    remote_total: packages.reduce((sum, pkg) => sum + pkg.total, 0),
    remote_status: first.remoteStatus,
    buyer_kind: first.buyerKind ?? "individual",
  })
  return row
}

/** An awaiting package held: its matched lines reserved, no order (adr/0092 §3). */
async function hold(context: OrderContext, row: OrderRow, packages: readonly RemoteOrder[]) {
  const listings = await listingsFor(context, packages)
  const sales = await ensureSalesChannel(context.container, context.channel)
  const lines = packages.flatMap((pkg) =>
    pkg.lines.flatMap((line) => {
      const key = context.listingKey === "barcode" ? line.barcode : line.stockCode
      const listing = key ? listings.get(key) : undefined
      return listing && !line.cancelled ? [{ line, listing }] : []
    })
  )
  const made = { reservations: [] as string[], levels: [] as string[] }
  const reserved = await reserveLines(
    context.container,
    {
      location_ids: sales.location_ids,
      lines: lines.map(({ line, listing }) => ({
        line_item_id: null,
        variant_id: listing.variant_id,
        quantity: line.quantity,
        title: line.title ?? listing.variant_id,
        description: `marketplace hold ${context.channel} ${row.remote_order_number}`,
      })),
    },
    made
  )
  const holds: Record<string, string[]> = {}
  lines.forEach(({ line }, index) => {
    holds[line.remoteLineId] = reserved.reservations[index] ?? []
  })
  await writePackages(context, row.id, packages, listings, {}, holds)
}

/** Lets an awaiting or unmatched order's holds go. */
async function releaseHolds(context: OrderContext, row: OrderRow) {
  const packages = await packageRowsOf(context, row.id)
  for (const line of await lineRowsOf(
    context,
    packages.map((pkg) => pkg.id)
  )) {
    if (!line.line_item_id && line.reservation_id) {
      await releaseLine(context, line)
    }
  }
}

/** An order of ours: packages and lines follow, cancelled units go; all gone cancels it. */
async function syncOpen(context: OrderContext, row: OrderRow, packages: readonly RemoteOrder[]) {
  const before = new Map(
    (await packageRowsOf(context, row.id)).map((pkg) => [pkg.remote_package_id, pkg.stage])
  )
  const listings = await listingsFor(context, packages)
  const rows = await writePackages(context, row.id, packages, listings, {})
  const lines = await lineRowsOf(
    context,
    [...rows.values()].map((pkg) => pkg.id)
  )
  const issues: IssueInput[] = []
  const marketplace = marketplaceOf(context.container)
  for (const pkg of packages) {
    const remoteId = pkg.remotePackageId ?? pkg.remoteOrderNumber
    const pkgRow = rows.get(remoteId)
    const closed = pkg.stage === "cancelled" || pkg.stage === "unsupplied"
    const was = before.get(remoteId)
    if (closed && was && PICKED_STAGES.has(was as RemoteOrder["stage"])) {
      issues.push(
        orderIssue(
          row.remote_order_number,
          "order_cancelled_after_pick",
          "state_conflict",
          `Paket ${remoteId}: ${pkg.remoteStatus}`
        )
      )
    }
    for (const remote of pkg.lines) {
      const line = lines.find(
        (each) =>
          each.remote_line_id === remote.remoteLineId && each.marketplace_package_id === pkgRow?.id
      )
      if (!line) {
        continue
      }
      if ((closed || remote.cancelled) && line.cancelled_quantity < line.quantity) {
        await releaseLine(context, line)
        await marketplace.updateMarketplaceOrderLines({
          id: line.id,
          cancelled_quantity: line.quantity,
        })
        line.cancelled_quantity = line.quantity
      }
    }
  }
  if (lines.length > 0 && lines.every((line) => line.cancelled_quantity >= line.quantity)) {
    try {
      if (row.order_id) {
        await cancelOrderWorkflow(context.container as MedusaContainer).run({
          input: { order_id: row.order_id },
        })
      }
      await marketplace.updateMarketplaceOrders({ id: row.id, state: "cancelled" })
    } catch (error) {
      logger.warn({ event: "marketplaces.order_cancel_failed", err: errorSummary(error) })
      issues.push(
        orderIssue(row.remote_order_number, "order_cancelled_after_pick", "state_conflict", "")
      )
    }
  }
  await reportIssues(context.container, context.channel, issues, context.at)
}

/** Applies one order's packages read in a window (all the same remote order number). */
export async function applyOrder(
  context: OrderContext,
  packages: readonly RemoteOrder[]
): Promise<void> {
  const number = packages[0]?.remoteOrderNumber
  if (!number) {
    return
  }
  const row = await orderRowOf(context, number)
  const live = packages.some(isLive)
  const allClosed = packages.every((pkg) => CLOSED_STAGES.has(pkg.stage) || pkg.stage === "unknown")
  if (!row) {
    if (allClosed) {
      return
    }
    const claimed = await claimRow(context, packages, live ? "open" : "awaiting")
    if (live) {
      try {
        await importOrder(context, claimed, packages)
      } catch (error) {
        // Nothing of it stays: the next read tries again from the start
        await marketplaceOf(context.container).deleteMarketplaceOrders([claimed.id])
        throw error
      }
    } else {
      await hold(
        context,
        claimed,
        packages.filter((pkg) => pkg.stage === "awaiting")
      )
    }
    return
  }
  if (row.state === "awaiting" || row.state === "unmatched") {
    if (live) {
      await releaseHolds(context, row)
      await importOrder(context, row, packages)
    } else if (allClosed) {
      await releaseHolds(context, row)
      await writePackages(context, row.id, packages, new Map(), {})
      await marketplaceOf(context.container).updateMarketplaceOrders({
        id: row.id,
        state: "cancelled",
      })
    } else {
      await writePackages(context, row.id, packages, new Map(), {})
    }
    return
  }
  if (row.state === "open") {
    await syncOpen(context, row, packages)
    return
  }
  await writePackages(context, row.id, packages, new Map(), {})
}
