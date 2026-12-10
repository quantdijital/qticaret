import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ensureSalesChannel } from "../orders-channel"
import { variantFacts } from "../stock-data"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"

type Container = Pick<MedusaContainer, "resolve">

/**
 * Our side of an adopted listing's stock (review C2): what the stock-price
 * run would read for the variants (sellable in the channel's sales
 * channel, whose warehouses are the shop's), and the warehouse a stock
 * the shop takes from the marketplace is written to.
 */

/** Our sellable stock a variant; null where the variant keeps none (untracked). */
export async function ourStock(
  container: Container,
  channel: MarketplaceChannelName,
  variantIds: readonly string[]
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>()
  if (variantIds.length === 0) {
    return out
  }
  const sales = await ensureSalesChannel(container, channel)
  const facts = await variantFacts(container, [...new Set(variantIds)], sales.sales_channel_id)
  for (const id of variantIds) {
    const fact = facts.get(id)
    // A variant gone sends nothing of its own: read as none
    out.set(id, fact ? (fact.tracked ? fact.sellable : null) : 0)
  }
  return out
}

/**
 * The warehouse the channel sells from that takes a stock: the shop's
 * default one where the channel sells from it, else the channel's first;
 * null when the channel sells from none (or the shop has none yet).
 */
export async function channelLocation(
  container: Container,
  channel: MarketplaceChannelName
): Promise<string | null> {
  const sales = await ensureSalesChannel(container, channel)
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "store", fields: ["default_location_id"] })
  const preferred = (data[0] as { default_location_id?: string | null } | undefined)
    ?.default_location_id
  if (preferred && sales.location_ids.includes(preferred)) {
    return preferred
  }
  return sales.location_ids[0] ?? null
}

/** Whether our stock written at `locationId` is what the channel sells. */
export async function sellsFrom(
  container: Container,
  channel: MarketplaceChannelName,
  locationId: string | null
): Promise<boolean> {
  if (!locationId) {
    return false
  }
  const sales = await ensureSalesChannel(container, channel)
  return sales.location_ids.includes(locationId)
}
