import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import { marketplaceOf } from "./listings-context"
import { noteAttempt } from "./orders-attempts"
import { ensureSalesChannel } from "./orders-channel"
import { listingsFor } from "./orders-import"
import type { OrderContext } from "./orders-import"
import { lineRowsOf, packageRowsOf, releaseLine, writePackages } from "./orders-rows"
import type { OrderRow } from "./orders-rows"
import { reserveLines, undoReserve } from "./steps/reserve-lines"

/** An awaiting order's holds: reservations without an order (adr/0092 §3). */

/** An awaiting package held: its matched lines reserved, no order (adr/0092 §3). */
export async function hold(context: OrderContext, row: OrderRow, packages: readonly RemoteOrder[]) {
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
  try {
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
  } catch (error) {
    // Nothing held stays behind a hold that failed (review O2); the row is held again next read
    await undoReserve(context.container, made)
    // Counted and waiting like an import that failed (delta D5)
    await noteAttempt(context, row, true)
    throw error
  }
  if (row.state !== "awaiting") {
    await marketplaceOf(context.container).updateMarketplaceOrders({
      id: row.id,
      state: "awaiting",
    })
  }
}

/** Lets an awaiting or unmatched order's holds go. */
export async function releaseHolds(context: OrderContext, row: OrderRow) {
  const packages = await packageRowsOf(context, row.id)
  for (const line of await lineRowsOf(
    context,
    packages.map((pkg) => pkg.id)
  )) {
    if (!line.line_item_id && line.reservation_ids?.length) {
      await releaseLine(context, line)
    }
  }
}
