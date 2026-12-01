import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createSalesChannelsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"
import { marketplaceMarkOf, SUBSCRIBER_POLICY } from "../../lib/marketplaces/subscriber-policy"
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

/**
 * Whether the order came from a marketplace: the mark the import writes,
 * or its sales channel being a marketplace channel's (adr/0092 §9).
 */
export async function isMarketplaceOrder(container: Container, orderId: string): Promise<boolean> {
  const { data } = await graph(container).graph({
    entity: "order",
    fields: ["id", "sales_channel_id", "metadata"],
    filters: { id: orderId },
  })
  const order = data[0] as
    { sales_channel_id?: string | null; metadata?: Record<string, unknown> | null } | undefined
  if (!order) {
    return false
  }
  if (marketplaceMarkOf(order.metadata)) {
    return true
  }
  if (!order.sales_channel_id) {
    return false
  }
  const rows = await marketplaceOf(container).listMarketplaceChannels(
    { sales_channel_id: order.sales_channel_id },
    { take: 1, select: ["id"] }
  )
  return rows.length > 0
}

/** The channel's invoices are ours (T-P7b's `invoice_by`); out until the shop chooses so. */
async function invoicesOurs(container: Container, orderId: string): Promise<boolean> {
  const { data } = await graph(container).graph({
    entity: "order",
    fields: ["metadata"],
    filters: { id: orderId },
  })
  const mark = marketplaceMarkOf(
    (data[0] as { metadata?: Record<string, unknown> } | undefined)?.metadata
  )
  if (!mark) {
    return false
  }
  const [row] = await marketplaceOf(container).listMarketplaceChannels(
    { channel: mark.channel, market: mark.market },
    { take: 1, select: ["listing_settings"] }
  )
  const settings = row?.listing_settings as Record<string, unknown> | null | undefined
  return settings?.["invoice_by"] === "ours"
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
  if (policy === "run" || !(await isMarketplaceOrder(container, orderId))) {
    return false
  }
  return policy === "skip" ? true : !(await invoicesOurs(container, orderId))
}
