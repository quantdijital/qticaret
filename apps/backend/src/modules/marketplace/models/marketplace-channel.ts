import { model } from "@medusajs/framework/utils"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"

export const MARKETPLACE_CHANNELS = ["trendyol"] as const
export type MarketplaceChannelName = (typeof MARKETPLACE_CHANNELS)[number]

/**
 * One marketplace the shop sells on (adr/0092 §1), one row per channel.
 * Its secrets are not here: they are `integration-credentials`'. P2 keeps
 * the catalogue's last refresh; the later PRs add the sales channel, the
 * price rule, the stock buffer and the cargo and invoice choices as their
 * features arrive.
 */
export const MarketplaceChannel = model
  .define("marketplace_channel", {
    id: model.id({ prefix: "mpch" }).primaryKey(),
    channel: model.enum([...MARKETPLACE_CHANNELS]),
    /** The marketplace within the channel (Amazon DE, FR…); the Turkish channels use `default`. */
    market: model.text().default(DEFAULT_MARKET),
    /** The shop's switch (docs/entegrasyonlar/pazaryeri.md §9); the package flag decides first. */
    enabled: model.boolean().default(false),
    /** When the category tree was last read in full. */
    catalog_refreshed_at: model.dateTime().nullable(),
    /** The client's failure word of the last refresh (`auth`, `rate_limited`); null when it worked. */
    catalog_error: model.text().nullable(),
  })
  .indexes([{ on: ["channel", "market"], unique: true, where: "deleted_at IS NULL" }])
