import type { MedusaContainer } from "@medusajs/framework/types"
import { isConflictError } from "../lib/errors"
import { errorSummary, logger } from "../lib/logging"
import type { MarketplaceChannelName } from "../lib/marketplaces/types"
import { planModeFor } from "../lib/plan-guard"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { channelFlag } from "../lib/marketplaces/channels"
import { CATALOG_ADAPTERS } from "../workflows/marketplace/adapters"
import { runCatalogRefresh } from "../workflows/marketplace/refresh"
import { assertRunnable } from "../workflows/marketplace/core"

/**
 * Each channel's category tree and its mapped categories' attributes, read
 * again weekly as the marketplaces suggest (docs/entegrasyonlar/
 * pazaryeri.md §7). A channel only with its package flag and a stored
 * account, the shop not suspended; a failure is kept on the channel for
 * the panel and the next week tries again (the panel's button sooner).
 * One channel's failure does not stop the next.
 */
export default async function marketplaceCatalogRefresh(container: MedusaContainer) {
  if ((await planModeFor(container)) === "suspended") {
    return
  }
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const adapters = Object.entries(CATALOG_ADAPTERS) as [
    MarketplaceChannelName,
    NonNullable<(typeof CATALOG_ADAPTERS)[MarketplaceChannelName]>,
  ][]
  for (const [channel, adapter] of adapters) {
    try {
      if (!(await flags.isFeatureEnabled(channelFlag(channel)))) {
        continue
      }
      if (!(await adapter.connected(container))) {
        continue
      }
      // A copy of the shop, or a suspended account, reads nothing (adr/0092 §10)
      await assertRunnable(container, channel, "catalog")
      await runCatalogRefresh(container, channel)
    } catch (error) {
      if (isConflictError(error)) {
        // The panel's refresh is running now (this week is read), or the channel may not run here
        continue
      }
      logger.warn({
        event: "marketplaces.catalog_refresh_failed",
        channel,
        err: errorSummary(error),
      })
    }
  }
}

export const config = {
  name: "marketplace-catalog-refresh",
  // Mondays 04:20, the shop's quiet hours
  schedule: "20 4 * * 1",
}
