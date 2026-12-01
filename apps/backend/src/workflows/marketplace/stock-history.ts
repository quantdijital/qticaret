import type { MedusaContainer } from "@medusajs/framework/types"
import { historyAfterSend } from "../../lib/marketplaces/price-reference"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { marketplaceOf } from "./listings-context"
import { storedKurus } from "./stock-data"

type Container = Pick<MedusaContainer, "resolve">

/** A sale price that took effect on the channel: on its Turkish day, after `before`. */
export interface PriceInForce {
  listing_id: string
  day: string
  /** Kuruş. */
  price: number
  /** Kuruş, the price in force before it; null before any. */
  before: number | null
}

/**
 * The channel's price history (`price-reference.ts`), written only for a
 * price the marketplace took (PR #645 verification): a line sent as a
 * batch is written once the batch accepts it (`stock-batches.ts`), a
 * repeat already there at once (`stock-send.ts`). A refused price never
 * enters the ten-day reference nor the next day's `prev_price`.
 */
export async function recordPricesInForce(
  container: Container,
  channel: MarketplaceChannelName,
  entries: readonly PriceInForce[]
): Promise<void> {
  if (entries.length === 0) {
    return
  }
  const marketplace = marketplaceOf(container)
  const rows = await marketplace.listMarketplacePriceHistories(
    {
      channel,
      market: DEFAULT_MARKET,
      listing_id: [...new Set(entries.map((entry) => entry.listing_id))],
      day: [...new Set(entries.map((entry) => entry.day))],
    },
    { select: ["listing_id", "day", "min_price", "last_price", "prev_price"] }
  )
  const days = new Map(
    rows.map((row) => [
      `${row.listing_id}|${row.day}`,
      {
        day: row.day,
        min_price: storedKurus(row.min_price) ?? 0,
        last_price: storedKurus(row.last_price) ?? 0,
        prev_price: storedKurus(row.prev_price),
      },
    ])
  )
  const created = new Set<string>()
  const creates: Record<string, unknown>[] = []
  for (const entry of entries) {
    const key = `${entry.listing_id}|${entry.day}`
    const before = days.get(key)
    const next = historyAfterSend(before, entry.day, entry.price, entry.before)
    days.set(key, next)
    if (!before) {
      created.add(key)
      creates.push({ channel, market: DEFAULT_MARKET, listing_id: entry.listing_id, ...next })
    } else if (!created.has(key)) {
      if (before.min_price !== next.min_price || before.last_price !== next.last_price) {
        await marketplace.updateMarketplacePriceHistories({
          selector: {
            channel,
            market: DEFAULT_MARKET,
            listing_id: entry.listing_id,
            day: entry.day,
          },
          data: { min_price: next.min_price, last_price: next.last_price },
        } as never)
      }
    } else {
      const row = creates.find(
        (item) => item["listing_id"] === entry.listing_id && item["day"] === entry.day
      )
      Object.assign(row ?? {}, next)
    }
  }
  if (creates.length > 0) {
    await marketplace.createMarketplacePriceHistories(creates as never)
  }
}
