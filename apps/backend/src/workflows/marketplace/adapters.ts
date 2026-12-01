import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import {
  fetchCategoryAttributes,
  fetchCategoryTree,
  trendyolApi,
  trendyolCredentialsOf,
  trendyolFailureOf,
} from "../../lib/marketplaces/trendyol"
import type {
  CategoryRow,
  MarketplaceChannelName,
  RemoteAttribute,
  RemoteId,
} from "../../lib/marketplaces/types"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import { MARKETPLACES_TRENDYOL } from "../../modules/platform-settings/features"

type Container = Pick<MedusaContainer, "resolve">

/** A channel's catalogue calls with the shop's account already in hand. */
export interface CatalogSession {
  fetchTree: () => Promise<CategoryRow[]>
  fetchAttributes: (remoteId: RemoteId) => Promise<RemoteAttribute[]>
}

/**
 * What the catalogue workflows need from a channel (docs/entegrasyonlar/
 * pazaryeri-standardi.md): its package flag, its account and its two
 * reads. A channel listed in `MARKETPLACE_CHANNELS` without one here
 * answers `marketplaces.not_supported`.
 */
export interface CatalogAdapter {
  /** The package flag the channel's routes, jobs and background job need on. */
  feature: string
  /** Whether a usable account is stored (the weekly job asks; never throws for none). */
  connected: (container: Container) => Promise<boolean>
  /** The calls with the shop's account; refused (400) when none is usable. */
  open: (container: Container) => Promise<CatalogSession>
  /** The client's failure word kept on the channel (`auth`, `rate_limited`…). */
  failureOf: (error: unknown) => string
}

const storedAccount = (container: Container, provider: string) =>
  container
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .read(provider)

const trendyol: CatalogAdapter = {
  feature: MARKETPLACES_TRENDYOL,
  connected: async (container) =>
    trendyolCredentialsOf(await storedAccount(container, "trendyol")) !== null,
  open: async (container) => {
    const credentials = trendyolCredentialsOf(await storedAccount(container, "trendyol"))
    if (!credentials) {
      throw new ValidationError("marketplaces.trendyol_not_connected")
    }
    return {
      fetchTree: () => fetchCategoryTree(trendyolApi(), credentials),
      fetchAttributes: (remoteId) => fetchCategoryAttributes(trendyolApi(), credentials, remoteId),
    }
  },
  failureOf: (error) => trendyolFailureOf(error),
}

export const CATALOG_ADAPTERS: Readonly<Partial<Record<MarketplaceChannelName, CatalogAdapter>>> = {
  trendyol,
}

/** The channel's adapter; a known channel with none yet is 404 `marketplaces.not_supported`. */
export function catalogAdapter(channel: MarketplaceChannelName): CatalogAdapter {
  const adapter = CATALOG_ADAPTERS[channel]
  if (!adapter) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "marketplaces.not_supported")
  }
  return adapter
}
