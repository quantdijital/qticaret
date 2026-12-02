import type { MedusaContainer } from "@medusajs/framework/types"
import { isConflictError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { channelFlag } from "../../lib/marketplaces/channels"
import { issueCodeOf } from "../../lib/marketplaces/issues"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { planModeFor } from "../../lib/plan-guard"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { CATALOG_ADAPTERS, openAdapter } from "./adapters"
import { assertRunnable, noteSync } from "./core"
import { underListingsLock } from "./listings-context"
import { pollBatches } from "./listings-poll"
import { reconcileAll, reconcilePending } from "./listings-reconcile"

/**
 * The listings' scheduled work for every channel that can list (T-P3,
 * pazaryeri.md §7): the batches' results every two minutes, the pending
 * listings every quarter hour, every listing nightly. A channel only with
 * its package flag, a stored account and its gate open (not paused,
 * suspended or bound elsewhere); under its listings key, skipped while a
 * push holds it. One channel's failure does not stop the next.
 */
export type ListingRun = "batches" | "pending" | "all"

export async function runListingSync(container: MedusaContainer, run: ListingRun): Promise<void> {
  if ((await planModeFor(container)) === "suspended") {
    return
  }
  const flags = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
  for (const [channel, catalog] of Object.entries(CATALOG_ADAPTERS) as [
    MarketplaceChannelName,
    NonNullable<(typeof CATALOG_ADAPTERS)[MarketplaceChannelName]>,
  ][]) {
    try {
      if (
        !(await flags.isFeatureEnabled(channelFlag(channel))) ||
        !(await catalog.connected(container))
      ) {
        continue
      }
      const adapter = await openAdapter(container, channel)
      if (!adapter.pushListings) {
        continue
      }
      await assertRunnable(container, channel, "listings")
      if (run !== "batches") {
        await noteSync(container, channel, "listings", { started: true })
      }
      await underListingsLock(
        container,
        channel,
        async () => {
          if (run === "batches") {
            await pollBatches(container, channel, adapter)
          } else if (run === "pending") {
            await reconcilePending(container, channel, adapter)
          } else {
            await reconcileAll(container, channel, adapter)
          }
        },
        1
      )
      if (run !== "batches") {
        await noteSync(container, channel, "listings", { ok: true })
      }
    } catch (error) {
      if (isConflictError(error)) {
        // A push holds the key, or the channel may not run here now
        continue
      }
      await noteSync(container, channel, "listings", { error: issueCodeOf(error) })
      logger.warn({
        event: "marketplaces.listing_sync_failed",
        channel,
        run,
        err: errorSummary(error),
      })
    }
  }
}
