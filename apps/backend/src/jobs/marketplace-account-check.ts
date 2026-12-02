import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../lib/logging"
import { channelFlag } from "../lib/marketplaces/channels"
import { currentInstance } from "../lib/marketplaces/gate"
import { AUTH_RECHECK_MS } from "../lib/marketplaces/issues"
import { ADAPTER_FACTORIES } from "../lib/marketplaces/registry"
import type { MarketplaceChannelName } from "../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../modules/platform-settings"
import type PlatformSettingsModuleService from "../modules/platform-settings/service"
import { openAdapter } from "../workflows/marketplace/adapters"
import { marketplaceOf } from "../workflows/marketplace/catalog"
import { noteCallFailed, noteCallWorked } from "../workflows/marketplace/core"

/**
 * The way back from `suspended_auth` (docs/entegrasyonlar/pazaryeri-
 * standardi.md §3): every thirty minutes a suspended channel's account is
 * checked; accepted, the channel opens on its own and its account issue
 * closes. Only on the instance the account is bound to; the order fetch
 * joins this loop with T-P5 (a valid key misses no order).
 */
export default async function marketplaceAccountCheck(container: MedusaContainer) {
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  const marketplace = marketplaceOf(container)
  const instance = currentInstance()
  for (const channel of Object.keys(ADAPTER_FACTORIES) as MarketplaceChannelName[]) {
    try {
      const gate = await marketplace.gate(channel)
      if (gate?.state !== "suspended_auth" || gate.bound_instance !== instance) {
        continue
      }
      const now = new Date()
      const last = new Date(gate.auth_checked_at ?? 0).getTime()
      if (now.getTime() - last < AUTH_RECHECK_MS - 60_000) {
        continue
      }
      if (!(await flags.isFeatureEnabled(channelFlag(channel)))) {
        continue
      }
      await marketplace.noteAuthCheck(channel, now)
      const adapter = await openAdapter(container, channel)
      const check = await adapter.checkAccount()
      if (check.status === "valid") {
        await noteCallWorked(container, channel, now)
        logger.info({ event: "marketplaces.account_restored", channel })
      }
    } catch (error) {
      await noteCallFailed(container, channel, error)
      logger.warn({ event: "marketplaces.account_check_failed", channel, err: errorSummary(error) })
    }
  }
}

export const config = {
  name: "marketplace-account-check",
  schedule: "*/10 * * * *",
}
