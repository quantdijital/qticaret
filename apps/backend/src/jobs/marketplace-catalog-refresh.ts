import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../lib/logging"
import { trendyolCredentialsOf } from "../lib/marketplaces/trendyol"
import { planModeFor } from "../lib/plan-guard"
import { INTEGRATION_CREDENTIALS_MODULE } from "../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../modules/integration-credentials/service"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import { MARKETPLACES_TRENDYOL } from "../modules/platform-settings/features"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { isConflictError } from "../lib/errors"
import { runTrendyolCatalogRefresh } from "../workflows/marketplace/refresh"

/**
 * Trendyol's category tree and the mapped categories' attributes, read
 * again weekly as Trendyol suggests (docs/entegrasyonlar/pazaryeri.md §7).
 * Only with the package's flag, a stored account and the shop not
 * suspended; a failure is kept on the channel for the panel and the next
 * week tries again (the panel's button sooner).
 */
export default async function marketplaceCatalogRefresh(container: MedusaContainer) {
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  if (!(await flags.isFeatureEnabled(MARKETPLACES_TRENDYOL))) {
    return
  }
  if ((await planModeFor(container)) === "suspended") {
    return
  }
  const account = await container
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .read("trendyol")
  if (!trendyolCredentialsOf(account)) {
    return
  }
  try {
    await runTrendyolCatalogRefresh(container)
  } catch (error) {
    if (isConflictError(error)) {
      // The panel's refresh is running now: this week is read already
      return
    }
    logger.warn({ event: "marketplaces.catalog_refresh_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "marketplace-catalog-refresh",
  // Mondays 04:20, the shop's quiet hours
  schedule: "20 4 * * 1",
}
