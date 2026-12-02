import type { Capabilities, MarketplaceAdapter, ResolvedAccount } from "./adapter"
import { N11_CAPABILITIES, createN11Adapter } from "./n11/adapter"
import { TRENDYOL_CAPABILITIES, createTrendyolAdapter } from "./trendyol/adapter"
import type { MarketplaceChannelName } from "./types"

type AdapterFactory = (account: ResolvedAccount) => MarketplaceAdapter

/**
 * The channels with an adapter (docs/entegrasyonlar/pazaryeri-standardi.md
 * §2). A channel in `MARKETPLACE_CHANNELS` without one here answers
 * `marketplaces.not_supported`.
 */
export const ADAPTER_FACTORIES: Readonly<Partial<Record<MarketplaceChannelName, AdapterFactory>>> =
  {
    trendyol: (account) => createTrendyolAdapter(account),
    n11: (account) => createN11Adapter(account),
  }

/** What each channel can do without an account in hand (the panel's choices, a save's check). */
export const CHANNEL_CAPABILITIES: Readonly<
  Partial<Record<MarketplaceChannelName, Readonly<Capabilities>>>
> = { trendyol: TRENDYOL_CAPABILITIES, n11: N11_CAPABILITIES }

export const hasAdapter = (channel: MarketplaceChannelName): boolean =>
  Object.hasOwn(ADAPTER_FACTORIES, channel)

/**
 * The channel's adapter bound to the shop's account: the unsealed secrets
 * live in the instance alone, for its life, never handed to a method.
 * Refused (400 `marketplaces.<channel>_not_connected`) when the account is
 * incomplete; throws for a channel without an adapter.
 */
export function createAdapter(account: ResolvedAccount): MarketplaceAdapter {
  const factory = ADAPTER_FACTORIES[account.channel]
  if (!factory) {
    throw new Error(`marketplaces: no adapter for ${account.channel}`)
  }
  return factory(account)
}

/** What a package push may tell on the channel (`nextPushStep`'s `can`). */
export const pushAbilityOf = (
  channel: MarketplaceChannelName
): Pick<Capabilities, "packageInvoiced"> => ({
  packageInvoiced: CHANNEL_CAPABILITIES[channel]?.packageInvoiced ?? true,
})
