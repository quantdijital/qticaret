/**
 * The marketplace channels and each one's platform flag
 * (`marketplaces.<channel>`, sold and turned on per shop; backend
 * lib/marketplaces/channels.ts). A new channel is one entry.
 */
export type MarketplaceChannel = "trendyol" | "n11"

export const CHANNEL_FLAGS: Readonly<Record<MarketplaceChannel, string>> = {
  trendyol: "marketplaces.trendyol",
  n11: "marketplaces.n11",
}
