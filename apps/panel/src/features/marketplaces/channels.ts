/**
 * The marketplace channels and each one's platform flag
 * (`marketplaces.<channel>`, sold and turned on per shop; backend
 * lib/marketplaces/channels.ts). A new channel is one entry each.
 */
export type MarketplaceChannel = "trendyol" | "n11"

export const CHANNEL_FLAGS: Readonly<Record<MarketplaceChannel, string>> = {
  trendyol: "marketplaces.trendyol",
  n11: "marketplaces.n11",
}

/** Each channel's page; the order is the menu's (the first sold one is where it leads). */
export const CHANNEL_PATHS = {
  trendyol: "/settings/marketplaces/trendyol",
  n11: "/settings/marketplaces/n11",
} as const satisfies Record<MarketplaceChannel, string>

/** The marketplace's own name, as its badge shows it. */
export const CHANNEL_NAMES: Readonly<Record<MarketplaceChannel, string>> = {
  trendyol: "Trendyol",
  n11: "N11",
}

export const MARKETPLACE_CHANNELS = Object.keys(CHANNEL_PATHS) as MarketplaceChannel[]

export const isMarketplaceChannel = (value: unknown): value is MarketplaceChannel =>
  MARKETPLACE_CHANNELS.includes(value as MarketplaceChannel)

/** The channels the shop's package sells, in the menu's order. */
export const soldChannels = (flagOn: (key: string) => boolean): MarketplaceChannel[] =>
  MARKETPLACE_CHANNELS.filter((channel) => flagOn(CHANNEL_FLAGS[channel]))
