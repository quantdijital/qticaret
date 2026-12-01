import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

/**
 * The sale prices a channel was sent, one row a listing and Turkish day
 * (T-P4, `lib/marketplaces/price-reference.ts`): the struck-through price
 * on the channel may be at most its lowest of the last ten days, the
 * channel's own and not our site's. Kuruş; rows past forty days are dropped.
 */
export const MarketplacePriceHistory = model
  .define("marketplace_price_history", {
    id: model.id({ prefix: "mpph" }).primaryKey(),
    channel: model.text(),
    market: model.text().default(DEFAULT_MARKET),
    listing_id: model.text(),
    /** `YYYY-MM-DD`, Turkey's day. */
    day: model.text(),
    min_price: model.bigNumber(),
    last_price: model.bigNumber(),
    /** The price in force before the day's first send; null before any. */
    prev_price: model.bigNumber().nullable(),
  })
  .indexes([
    { on: ["channel", "market", "listing_id", "day"], unique: true, where: "deleted_at IS NULL" },
    { on: ["listing_id"], where: "deleted_at IS NULL" },
  ])
