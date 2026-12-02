import type { IInventoryService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import { lineKeyOf, moneyHolds } from "../../lib/marketplaces/order-plan"
import type { ListingRef } from "../../lib/marketplaces/order-plan"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import type { OrderContext } from "./orders-import"

/**
 * The order's package and line rows (standard §4): packages upserted by
 * their id, lines by theirs. A line read in another package than before
 * moved there (a split): its row follows, its Medusa line stays, and the
 * package it left points to the new one (`superseded_by`).
 */

export interface OrderRow {
  id: string
  remote_order_number: string
  order_id: string | null
  state: "awaiting" | "unmatched" | "importing" | "failed" | "open" | "cancelled"
  /** Attempts that came to nothing; above 0 an order may have been placed unbound. */
  import_attempts?: number
}

export interface LineRow {
  id: string
  marketplace_package_id: string
  remote_line_id: string
  line_item_id: string | null
  reservation_ids: string[] | null
  quantity: number
  cancelled_quantity: number
}

export interface PackageRow {
  id: string
  remote_package_id: string
  stage: string
}

const scope = (context: OrderContext) => ({ channel: context.channel, market: DEFAULT_MARKET })

/** A hold's reservations as the json column takes them; none, null. */
const idsJson = (ids: readonly string[] | undefined) =>
  ids && ids.length > 0 ? (ids as unknown as Record<string, unknown>) : null

export async function packageRowsOf(context: OrderContext, orderRowId: string) {
  return (await marketplaceOf(context.container).listMarketplacePackages(
    { marketplace_order_id: orderRowId },
    { select: ["id", "remote_package_id", "stage"] }
  )) as PackageRow[]
}

export async function lineRowsOf(context: OrderContext, packageIds: string[]) {
  if (packageIds.length === 0) {
    return [] as LineRow[]
  }
  return (await marketplaceOf(context.container).listMarketplaceOrderLines(
    { marketplace_package_id: packageIds },
    {
      select: [
        "id",
        "marketplace_package_id",
        "remote_line_id",
        "line_item_id",
        "reservation_ids",
        "quantity",
        "cancelled_quantity",
      ],
    }
  )) as unknown as LineRow[]
}

/** Writes the packages and their lines; returns the package rows by remote id. */
export async function writePackages(
  context: OrderContext,
  orderRowId: string,
  packages: readonly RemoteOrder[],
  listings: ReadonlyMap<string, ListingRef>,
  lineItems: Readonly<Record<string, string>>,
  holds: Readonly<Record<string, string[]>> = {}
): Promise<Map<string, PackageRow>> {
  const marketplace = marketplaceOf(context.container)
  const existing = await packageRowsOf(context, orderRowId)
  const byRemote = new Map(existing.map((row) => [row.remote_package_id, row]))
  const sorted = [...packages].sort(
    (a, b) => (a.updatedAt?.getTime() ?? 0) - (b.updatedAt?.getTime() ?? 0)
  )
  for (const pkg of sorted) {
    const remoteId = pkg.remotePackageId ?? pkg.remoteOrderNumber
    const fields = {
      remote_status: pkg.remoteStatus,
      stage: pkg.stage,
      ship_by_at: pkg.shipBy ?? null,
      cargo_tracking_number: pkg.trackingNumber ?? null,
      ...(pkg.carrierName === undefined ? {} : { carrier_name: pkg.carrierName }),
      remote_updated_at: pkg.updatedAt,
    }
    const known = byRemote.get(remoteId)
    if (known) {
      await marketplace.updateMarketplacePackages({ id: known.id, ...fields })
      byRemote.set(remoteId, { ...known, stage: pkg.stage })
    } else {
      const created = await marketplace.createMarketplacePackages({
        ...scope(context),
        ...fields,
        marketplace_order_id: orderRowId,
        remote_package_id: remoteId,
      })
      byRemote.set(remoteId, { id: created.id, remote_package_id: remoteId, stage: pkg.stage })
    }
  }
  const rows = [...byRemote.values()]
  const lines = await lineRowsOf(
    context,
    rows.map((row) => row.id)
  )
  const lineById = new Map(lines.map((line) => [line.remote_line_id, line]))
  for (const pkg of sorted) {
    const target = byRemote.get(pkg.remotePackageId ?? pkg.remoteOrderNumber)
    if (!target) {
      continue
    }
    for (const line of pkg.lines) {
      const key = lineKeyOf(line, context.listingKey)
      const listing = key ? listings.get(key) : undefined
      const known = lineById.get(line.remoteLineId)
      if (known) {
        if (known.marketplace_package_id !== target.id) {
          await marketplace.updateMarketplaceOrderLines({
            id: known.id,
            marketplace_package_id: target.id,
          })
          await marketplace.updateMarketplacePackages({
            id: known.marketplace_package_id,
            superseded_by: target.id,
          })
          lineById.set(line.remoteLineId, { ...known, marketplace_package_id: target.id })
        }
        const placedItem = lineItems[line.remoteLineId]
        const held = holds[line.remoteLineId]
        if (!known.line_item_id && placedItem) {
          await marketplace.updateMarketplaceOrderLines({
            id: known.id,
            line_item_id: placedItem,
            reservation_ids: null,
          })
        } else if (!known.line_item_id && held?.length) {
          // A line kept from a hold that failed is held again: its new reservations are its own (review O2)
          await marketplace.updateMarketplaceOrderLines({
            id: known.id,
            reservation_ids: idsJson(held),
          })
        }
        continue
      }
      if (!moneyHolds(line)) {
        // A line without a sane price (N11 gave none) is not kept: the order waits (unmatched)
        continue
      }
      const created = await marketplace.createMarketplaceOrderLines({
        ...scope(context),
        marketplace_package_id: target.id,
        remote_line_id: line.remoteLineId,
        remote_key: key,
        listing_id: listing?.id ?? null,
        variant_id: listing?.variant_id ?? null,
        line_item_id: lineItems[line.remoteLineId] ?? null,
        reservation_ids: idsJson(holds[line.remoteLineId]),
        quantity: line.quantity,
        cancelled_quantity: line.cancelled ? line.quantity : 0,
        unit_price: line.unitPrice,
        seller_discount: line.sellerDiscount ?? 0,
        marketplace_discount: line.marketplaceDiscount ?? 0,
        commission_amount: line.commissionAmount ?? null,
        commission_rate: line.commissionRate ?? null,
      })
      lineById.set(line.remoteLineId, {
        id: created.id,
        marketplace_package_id: target.id,
        remote_line_id: line.remoteLineId,
        line_item_id: lineItems[line.remoteLineId] ?? null,
        reservation_ids: null,
        quantity: line.quantity,
        cancelled_quantity: 0,
      })
    }
  }
  return byRemote
}

/** Lets a line's units go: its order line's reservations, or an awaiting hold. */
export async function releaseLine(context: OrderContext, line: LineRow): Promise<void> {
  const inventory = context.container.resolve<IInventoryService>(Modules.INVENTORY)
  const held = line.reservation_ids ?? []
  if (line.line_item_id) {
    await inventory.deleteReservationItemsByLineItem([line.line_item_id])
  } else if (held.length > 0) {
    // Every item of a multi-item variant held its own (review O2)
    await inventory.deleteReservationItems(held)
  }
  if (held.length > 0) {
    await marketplaceOf(context.container).updateMarketplaceOrderLines({
      id: line.id,
      reservation_ids: null,
    })
  }
}
