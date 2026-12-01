import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import type { MarketplaceAdapter, ResolvedAccount } from "../../lib/marketplaces/adapter"
import { issueCodeOf } from "../../lib/marketplaces/issues"
import { ADAPTER_FACTORIES, createAdapter } from "../../lib/marketplaces/registry"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type {
  CategoryRow,
  MarketplaceChannelName,
  RemoteAttribute,
  RemoteId,
} from "../../lib/marketplaces/types"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import type { CredentialProviderName } from "../../modules/integration-credentials/providers"

type Container = Pick<MedusaContainer, "resolve">

/** The shop's account for the channel, unsealed; null when none is stored. */
export async function resolvedAccount(
  container: Container,
  channel: MarketplaceChannelName,
  market: string = DEFAULT_MARKET
): Promise<ResolvedAccount | null> {
  const stored = await container
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .read(channel as CredentialProviderName)
  return stored ? { channel, market, settings: stored.settings, secrets: stored.secrets } : null
}

/**
 * The channel's adapter with the shop's account (`createAdapter`); refused
 * (400 `marketplaces.<channel>_not_connected`) when none is usable.
 */
export async function openAdapter(
  container: Container,
  channel: MarketplaceChannelName
): Promise<MarketplaceAdapter> {
  const account = await resolvedAccount(container, channel)
  if (!account) {
    throw new ValidationError(`marketplaces.${channel}_not_connected`)
  }
  return createAdapter(account)
}

/** A channel's catalogue calls with the shop's account already in hand. */
export interface CatalogSession {
  fetchTree: () => Promise<CategoryRow[]>
  fetchAttributes: (remoteId: RemoteId) => Promise<RemoteAttribute[]>
}

/**
 * What the catalogue workflows need from a channel: its account and its
 * two reads, through the channel's `MarketplaceAdapter`.
 */
export interface CatalogAdapter {
  /** Whether a usable account is stored (the weekly job asks; never throws for none). */
  connected: (container: Container) => Promise<boolean>
  /** The calls with the shop's account; refused (400) when none is usable. */
  open: (container: Container) => Promise<CatalogSession>
  /** The failure's code kept on the channel (`auth`, `rate_limited`…, standard §2 `IssueCode`). */
  failureOf: (error: unknown) => string
}

const catalogOf = (channel: MarketplaceChannelName): CatalogAdapter => ({
  connected: async (container) => {
    try {
      await openAdapter(container, channel)
      return true
    } catch (error) {
      if (error instanceof ValidationError) {
        return false
      }
      throw error
    }
  },
  open: async (container) => {
    const adapter = await openAdapter(container, channel)
    const market = { market: DEFAULT_MARKET }
    return {
      fetchTree: () => adapter.listCategories(market),
      fetchAttributes: (remoteId) => adapter.categoryAttributes(market, remoteId),
    }
  },
  failureOf: issueCodeOf,
})

export const CATALOG_ADAPTERS: Readonly<Partial<Record<MarketplaceChannelName, CatalogAdapter>>> =
  Object.fromEntries(
    (Object.keys(ADAPTER_FACTORIES) as MarketplaceChannelName[]).map((channel) => [
      channel,
      catalogOf(channel),
    ])
  )

/** The channel's adapter; a known channel with none yet is 404 `marketplaces.not_supported`. */
export function catalogAdapter(channel: MarketplaceChannelName): CatalogAdapter {
  const adapter = CATALOG_ADAPTERS[channel]
  if (!adapter) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_supported")
  }
  return adapter
}
