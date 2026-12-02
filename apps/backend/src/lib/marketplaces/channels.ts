import type { MarketplaceChannelName } from "./types"

/**
 * Each channel's platform flag (packages/types control-plane
 * platform-flags.ts): every integration is sold and turned on per shop on
 * its own. Off, the channel's routes answer as missing and its jobs do not
 * run. A new channel is one entry here, one in `MARKETPLACE_CHANNELS` and
 * its flag in the registry.
 */
export const CHANNELS: Readonly<Record<MarketplaceChannelName, { flag: string }>> = {
  trendyol: { flag: "marketplaces.trendyol" },
  n11: { flag: "marketplaces.n11" },
}

export const channelFlag = (channel: MarketplaceChannelName): string => CHANNELS[channel].flag
