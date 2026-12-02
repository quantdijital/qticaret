import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ConflictError, ValidationError } from "../../../lib/errors"
import { erasedEmail } from "../../../lib/compliance/retention"
import { CLOSED_STAGES } from "../../../lib/marketplaces/stages"
import type { PackageStage } from "../../../lib/marketplaces/adapter"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import type MarketplaceModuleService from "../../../modules/marketplace/service"
import { withoutBuyer } from "../../marketplace/claims-rows"
import type { ClaimRow } from "../../marketplace/claims-rows"
import { eraseOrderRecords } from "./orders"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A marketplace buyer's erasure (PR #644 review D6; docs/kvkk-envanter.md
 * "pazaryeri alıcısı"). The buyer has no customer record (adr/0092 §5), so
 * the customer's request cannot find their orders: staff look them up by
 * the phone on the order, or by a name together with the order number
 * (ours or the marketplace's), and erase those orders as a customer's are
 * (`eraseOrderRecords`): addresses, phone, notes, the parcels' addresses
 * and labels. The marketplace's own rows hold numbers and statuses only;
 * the issues were cleaned of the buyer before they were kept (standard
 * §2). An order still to be shipped is refused: its address is needed.
 * The invoice stays: the law keeps it (VUK).
 */

export interface BuyerSearch {
  phone?: string | undefined
  name?: string | undefined
  order_number?: string | undefined
}

export interface BuyerOrder {
  order_id: string
  display_id: number | null
  channel: string
  remote_order_number: string
  created_at: string | null
  /** The name's first letters only: enough to tell two orders apart. */
  name_hint: string | null
  erased: boolean
}

/** At most this many orders a search answers. */
const LIMIT = 50

const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

/** Folded for comparing: Turkish lower case, single spaces. */
export const foldName = (value: string): string =>
  value.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim()

/** "Ayşe Yılmaz" → "A*** Y***". */
export const nameHint = (first?: string | null, last?: string | null): string | null => {
  const parts = [first, last].flatMap((part) => (part ? part.trim().split(/\s+/) : []))
  return parts.length > 0 ? parts.map((part) => `${part.slice(0, 1)}***`).join(" ") : null
}

/** The phone's last ten digits, the way Turkish numbers are told apart. */
export function phoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, "")
  if (digits.length < 10) {
    throw new ValidationError("legal.marketplace_search_invalid", { field: "phone" })
  }
  return digits.slice(-10)
}

async function salesChannels(container: Container): Promise<string[]> {
  const rows = await marketplaceOf(container).listMarketplaceChannels(
    { sales_channel_id: { $ne: null } },
    { select: ["sales_channel_id"] }
  )
  return rows.flatMap((row) => (row.sales_channel_id ? [row.sales_channel_id] : []))
}

/** Orders of the marketplace channels whose delivery or billing phone ends in these digits. */
async function byPhone(container: Container, key: string): Promise<string[]> {
  const channels = await salesChannels(container)
  if (channels.length === 0) {
    return []
  }
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  // The phone as typed on the order may carry spaces, dashes, a country code: digits only
  const found = await knex.raw<{ rows: { id: string }[] }>(
    `SELECT o.id FROM "order" o
       LEFT JOIN order_address s ON s.id = o.shipping_address_id
       LEFT JOIN order_address b ON b.id = o.billing_address_id
      WHERE o.deleted_at IS NULL
        AND o.sales_channel_id IN (${channels.map(() => "?").join(", ")})
        AND (right(regexp_replace(coalesce(s.phone, ''), '\\D', '', 'g'), 10) = ?
          OR right(regexp_replace(coalesce(b.phone, ''), '\\D', '', 'g'), 10) = ?)
      LIMIT ${String(LIMIT)}`,
    [...channels, key, key]
  )
  return found.rows.map((row) => row.id)
}

interface OrderRow {
  id: string
  display_id?: number | null
  created_at?: string | Date | null
  shipping_address?: {
    first_name?: string | null
    last_name?: string | null
    phone?: string | null
  } | null
  billing_address?: { first_name?: string | null; last_name?: string | null } | null
}

/**
 * The marketplace orders a search names: by phone, or by a name and an
 * order number together (a name alone would find strangers). 400 for a
 * search that is neither.
 */
export async function findMarketplaceBuyerOrders(
  container: Container,
  search: BuyerSearch
): Promise<BuyerOrder[]> {
  const marketplace = marketplaceOf(container)
  let orderIds: string[]
  const name = search.name ? foldName(search.name) : ""
  const number = search.order_number?.trim() ?? ""
  // Each word two letters at least: "A" alone would match almost any name (PR #648 review D5)
  const words = name === "" ? [] : name.split(" ")
  const named = words.length > 0 && words.every((word) => Array.from(word).length >= 2)
  if (search.phone) {
    orderIds = await byPhone(container, phoneKey(search.phone))
  } else if (named && number !== "") {
    const byRemote = await marketplace.listMarketplaceOrders(
      { remote_order_number: number, order_id: { $ne: null } },
      { select: ["order_id"], take: LIMIT }
    )
    orderIds = byRemote.flatMap((row) => (row.order_id ? [row.order_id] : []))
    if (/^\d{1,9}$/.test(number)) {
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "order",
        fields: ["id"],
        // Query takes the number as text, as `store/order-lookup` does
        filters: { display_id: number },
      })
      orderIds.push(...(data as { id: string }[]).map((row) => row.id))
    }
  } else {
    throw new ValidationError("legal.marketplace_search_invalid")
  }
  if (orderIds.length === 0) {
    return []
  }
  const rows = await marketplace.listMarketplaceOrders(
    { order_id: [...new Set(orderIds)] },
    { select: ["order_id", "channel", "remote_order_number"], take: LIMIT }
  )
  if (rows.length === 0) {
    return []
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "created_at",
      "shipping_address.first_name",
      "shipping_address.last_name",
      "shipping_address.phone",
      "billing_address.first_name",
      "billing_address.last_name",
    ],
    filters: { id: rows.flatMap((row) => (row.order_id ? [row.order_id] : [])) },
  })
  const orders = new Map((data as OrderRow[]).map((order) => [order.id, order]))
  return rows.flatMap((row) => {
    const order = row.order_id ? orders.get(row.order_id) : undefined
    if (!order) {
      return []
    }
    const ship = order.shipping_address
    const bill = order.billing_address
    if (!search.phone) {
      const names = [ship, bill].map((each) =>
        foldName(`${each?.first_name ?? ""} ${each?.last_name ?? ""}`)
      )
      if (!names.some((full) => words.every((word) => full.includes(word)))) {
        return []
      }
    }
    return [
      {
        order_id: order.id,
        display_id: order.display_id ?? null,
        channel: row.channel,
        remote_order_number: row.remote_order_number,
        created_at: order.created_at ? new Date(order.created_at).toISOString() : null,
        name_hint: nameHint(ship?.first_name, ship?.last_name),
        erased: ship?.first_name === "Anonim" && !ship.last_name && !ship.phone,
      },
    ]
  })
}

/**
 * The orders erased, after checks: each a marketplace order (400) and none
 * still to be shipped (409 `legal.erasure_marketplace_open`). Run again,
 * it changes nothing more.
 */
export async function eraseMarketplaceBuyer(
  container: Container,
  orderIds: string[],
  now: Date
): Promise<{ orders: number }> {
  const marketplace = marketplaceOf(container)
  const rows = await marketplace.listMarketplaceOrders(
    { order_id: orderIds },
    { select: ["id", "order_id"] }
  )
  const known = new Set(rows.map((row) => row.order_id))
  if (orderIds.some((id) => !known.has(id))) {
    throw new ValidationError("legal.erasure_not_marketplace", { field: "order_ids" })
  }
  const packages = await marketplace.listMarketplacePackages(
    { marketplace_order_id: rows.map((row) => row.id) },
    { select: ["id", "stage", "superseded_by", "invoice_link_revoked_at"] }
  )
  const open = new Set<PackageStage>(["awaiting", "created", "picking", "invoiced"])
  if (
    packages.some(
      (pkg) =>
        !pkg.superseded_by &&
        open.has(pkg.stage as PackageStage) &&
        !CLOSED_STAGES.has(pkg.stage as PackageStage)
    )
  ) {
    throw new ConflictError("legal.erasure_marketplace_open")
  }
  // The public invoice link shows the buyer's name and address: closed first (PR #648 review D1).
  // The invoice itself stays (VUK); staff still open it in the panel

  for (const pkg of packages.filter((each) => !each.invoice_link_revoked_at)) {
    await marketplace.updateMarketplacePackages({ id: pkg.id, invoice_link_revoked_at: now })
  }
  let erased = 0
  for (const orderId of orderIds) {
    erased += (await eraseOrderRecords(container, { id: orderId }, erasedEmail(orderId), now))
      .orders
  }
  await eraseClaims(container, orderIds, now)
  return { orders: erased }
}

/**
 * The orders' claims without the buyer (security review O1): each unit's
 * note and the shop's rejection text (it may quote them) cleared, the row
 * marked so the claims job does not write the note again. A rejection
 * still to be sent keeps its text until it goes: the marketplace needs it.
 */
export async function eraseClaims(
  container: Container,
  orderIds: string[],
  now: Date
): Promise<number> {
  const marketplace = marketplaceOf(container)
  const rows = (await marketplace.listMarketplaceClaims(
    { order_id: orderIds },
    { select: ["id", "status", "items", "erased_at"] }
  )) as unknown as Pick<ClaimRow, "id" | "status" | "items" | "erased_at">[]
  for (const row of rows) {
    await marketplace.updateMarketplaceClaims({
      id: row.id,
      items: withoutBuyer(row.items) as unknown as Record<string, unknown>,
      ...(row.status === "rejecting" ? {} : { reject_text: null }),
      erased_at: row.erased_at ? new Date(row.erased_at) : now,
    })
  }
  return rows.length
}
