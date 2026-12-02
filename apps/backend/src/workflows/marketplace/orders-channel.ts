import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createSalesChannelsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"
import type { RemoteOrder } from "../../lib/marketplaces/adapter"
import { isAbroad } from "../../lib/marketplaces/invoice"
import { PICKED_STAGES } from "../../lib/marketplaces/stages"
import { SUBSCRIBER_POLICY } from "../../lib/marketplaces/subscriber-policy"
import type { PolicySubscriber } from "../../lib/marketplaces/subscriber-policy"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { CHANNEL_NAMES } from "./issues"
import { marketplaceOf } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A marketplace channel's Medusa sales channel (adr/0092 §1) and the order
 * source filter (§9). The sales channel is made on first need and linked to
 * the warehouses of the shop's default sales channel: the stock it sells is
 * the shop's one stock (§3). It is not the storefront's channel: the
 * storefront's publishable key names its own.
 */

const graph = (container: Container) => container.resolve(ContainerRegistrationKeys.QUERY)

async function locationsOf(container: Container, salesChannelId: string): Promise<string[]> {
  const { data } = await graph(container).graph({
    entity: "sales_channel",
    fields: ["id", "stock_locations.id"],
    filters: { id: salesChannelId },
  })
  const row = data[0] as { stock_locations?: ({ id: string } | null)[] | null } | undefined
  return (row?.stock_locations ?? []).flatMap((location) => (location ? [location.id] : []))
}

export interface ChannelSales {
  sales_channel_id: string
  location_ids: string[]
}

export async function ensureSalesChannel(
  container: Container,
  channel: MarketplaceChannelName
): Promise<ChannelSales> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceChannels(
    { channel, market: DEFAULT_MARKET },
    { take: 1, select: ["id", "sales_channel_id"] }
  )
  if (!row) {
    throw new Error(`marketplaces.${channel}_not_connected`)
  }
  if (row.sales_channel_id) {
    return {
      sales_channel_id: row.sales_channel_id,
      location_ids: await locationsOf(container, row.sales_channel_id),
    }
  }
  const { result } = await createSalesChannelsWorkflow(container as MedusaContainer).run({
    input: {
      salesChannelsData: [
        { name: CHANNEL_NAMES[channel], description: "Pazaryeri siparişleri (adr/0092)" },
      ],
    },
  })
  const salesChannelId = (result[0] as { id: string }).id
  const { data: stores } = await graph(container).graph({
    entity: "store",
    fields: ["default_sales_channel_id"],
  })
  const defaultId = (stores[0] as { default_sales_channel_id?: string | null } | undefined)
    ?.default_sales_channel_id
  const locations = defaultId ? await locationsOf(container, defaultId) : []
  for (const id of locations) {
    await linkSalesChannelsToStockLocationWorkflow(container as MedusaContainer).run({
      input: { id, add: [salesChannelId] },
    })
  }
  await marketplace.updateMarketplaceChannels({ id: row.id, sales_channel_id: salesChannelId })
  return { sales_channel_id: salesChannelId, location_ids: locations }
}

/** The region an order in `currency` is placed in: one selling in it, else none. */
export async function regionFor(container: Container, currency: string): Promise<string | null> {
  const { data } = await graph(container).graph({
    entity: "region",
    fields: ["id"],
    filters: { currency_code: currency.toLowerCase() },
  })
  return (data[0] as { id: string } | undefined)?.id ?? null
}

/** A marketplace order's channel and market, as the import's own rows say. */
export interface OrderChannel {
  channel: MarketplaceChannelName
  market: string
}

/**
 * The marketplace an order came from (adr/0092 §9), from what only the
 * import writes: the order's sales channel being a marketplace channel's
 * (every import places its order there, from T-P5 on, before anything else
 * is written), else a marketplace order row bound to it. Never the
 * metadata mark alone: a storefront's cart metadata is copied to its order
 * by Medusa's completion. Null for any other order.
 */
export async function marketplaceChannelOf(
  container: Container,
  orderId: string
): Promise<OrderChannel | null> {
  const { data } = await graph(container).graph({
    entity: "order",
    fields: ["id", "sales_channel_id"],
    filters: { id: orderId },
  })
  const order = data[0] as { sales_channel_id?: string | null } | undefined
  if (!order) {
    return null
  }
  const marketplace = marketplaceOf(container)
  if (order.sales_channel_id) {
    const [row] = await marketplace.listMarketplaceChannels(
      { sales_channel_id: order.sales_channel_id },
      { take: 1, select: ["channel", "market"] }
    )
    if (row) {
      return { channel: row.channel as MarketplaceChannelName, market: row.market }
    }
  }
  const [bound] = await marketplace.listMarketplaceOrders(
    { order_id: orderId },
    { take: 1, select: ["channel", "market"] }
  )
  return bound ? { channel: bound.channel as MarketplaceChannelName, market: bound.market } : null
}

/** Whether the order came from a marketplace (`marketplaceChannelOf`). */
export async function isMarketplaceOrder(container: Container, orderId: string): Promise<boolean> {
  return (await marketplaceChannelOf(container, orderId)) !== null
}

/**
 * The channel's invoices are ours (T-P7b's `invoice_by`); out until the
 * shop chooses so. An order abroad is invoiced elsewhere whatever the
 * setting (owner, 2026-12-01).
 */
async function invoicesOurs(
  container: Container,
  orderId: string,
  mark: OrderChannel
): Promise<boolean> {
  const { data } = await graph(container).graph({
    entity: "order",
    fields: ["currency_code", "shipping_address.country_code"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | {
        currency_code?: string | null
        shipping_address?: { country_code?: string | null } | null
      }
    | undefined
  if (!order || isAbroad(order)) {
    return false
  }
  const [row] = await marketplaceOf(container).listMarketplaceChannels(
    { channel: mark.channel, market: mark.market },
    { take: 1, select: ["listing_settings"] }
  )
  const settings = row?.listing_settings as Record<string, unknown> | null | undefined
  return settings?.["invoice_by"] === "ours" && !(await invoicedElsewhere(container, orderId))
}

/**
 * A package of the order carries a number typed by the shop (one our
 * e-invoice did not give: no `invoice_id`): the order was invoiced
 * elsewhere, before the channel was switched to ours or by hand. Ours
 * must not issue a second one (PR #648 review O1).
 */
async function invoicedElsewhere(container: Container, orderId: string): Promise<boolean> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceOrders(
    { order_id: orderId },
    { select: ["id"], take: 1 }
  )
  if (!row) {
    return false
  }
  const typed = await marketplace.listMarketplacePackages(
    { marketplace_order_id: row.id, invoice_number: { $ne: null }, invoice_id: null },
    { select: ["id"], take: 1 }
  )
  return typed.length > 0
}

/**
 * A marketplace order's invoice waits for its package to be picked
 * (T-P7b, O6): till then the buyer may still cancel a line, and the
 * order is edited to match; an invoice queued earlier would fix the old
 * lines (an order with an invoice cannot be edited, adr/0033 §8). False
 * for any other order. The fulfillment job queues it once picked.
 */
export async function marketplaceInvoiceWaits(
  container: Container,
  orderId: string
): Promise<boolean> {
  const marketplace = marketplaceOf(container)
  const [row] = await marketplace.listMarketplaceOrders(
    { order_id: orderId },
    { select: ["id"], take: 1 }
  )
  if (!row) {
    return false
  }
  const packages = await marketplace.listMarketplacePackages(
    { marketplace_order_id: row.id, superseded_by: null },
    { select: ["stage", "last_pushed_status"] }
  )
  return !packages.some(
    (pkg) => pkg.last_pushed_status !== null || PICKED_STAGES.has(pkg.stage as RemoteOrder["stage"])
  )
}

/**
 * True when `subscriber` must not act on this order (`SUBSCRIBER_POLICY`):
 * a subscriber's first line. Any other order: false at once.
 */
export async function skipsMarketplaceOrder(
  container: Container,
  subscriber: PolicySubscriber,
  orderId: string
): Promise<boolean> {
  const policy = SUBSCRIBER_POLICY[subscriber]
  if (policy === "run") {
    return false
  }
  const mark = await marketplaceChannelOf(container, orderId)
  if (!mark) {
    return false
  }
  return policy === "skip" ? true : !(await invoicesOurs(container, orderId, mark))
}
