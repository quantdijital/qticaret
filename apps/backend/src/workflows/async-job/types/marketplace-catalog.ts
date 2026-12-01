import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../../lib/errors"
import { marketplaceChannelSchema } from "../../../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { channelFlag } from "../../../lib/marketplaces/channels"
import { CATALOG_ADAPTERS } from "../../marketplace/adapters"
import { assertRunnable } from "../../marketplace/core"
import { JOB_LOCK_WAIT_SECONDS, runCatalogRefresh } from "../../marketplace/refresh"
import type { JobType } from "./types"

export const MarketplaceCatalogInput = z.object({ channel: marketplaceChannelSchema }).strict()
export type MarketplaceCatalogInput = z.infer<typeof MarketplaceCatalogInput>

/**
 * A channel's category tree (and the mapped categories' attributes) read
 * outside the request, when the panel's button asks (security review O3):
 * queued by `POST /admin/marketplaces/:channel/catalog/refresh` only, one
 * at a time, under the same key as the weekly job. The run's failure is
 * kept on the channel for the panel too (`catalog_error`). Its mapped
 * attributes' budget (four minutes) keeps it inside the sweeper's ten.
 * The flag is the channel's: checked as the job is queued (`prepare`), a
 * channel off or without a catalogue adapter is an unknown kind; checked
 * again as it runs, with the channel's instance and state (`assertRunnable`).
 */
export const marketplaceCatalog: JobType<MarketplaceCatalogInput> = {
  input: MarketplaceCatalogInput,
  singleton: true,
  internal: true,
  managersOnly: true,
  resultTtlDays: 7,
  containsPersonalData: false,
  prepare: async (container, input) => {
    const adapter = CATALOG_ADAPTERS[input.channel]
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (!adapter || !(await settings.isFeatureEnabled(channelFlag(input.channel)))) {
      throw new ValidationError("async_job.type_unknown", { field: "type" })
    }
    return input
  },
  execute: async ({ container, progress }, input) => {
    // Queued while on; the plan may have dropped the channel since (adr/0092 §7)
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (!(await settings.isFeatureEnabled(channelFlag(input.channel)))) {
      throw new ValidationError(`marketplaces.${input.channel}_not_in_plan`)
    }
    // A copy of the shop, or a channel suspended for its account, reads nothing (adr/0092 §10)
    await assertRunnable(container, input.channel, "catalog")
    await progress(1)
    const { tree, attributes } = await runCatalogRefresh(container, input.channel, {
      waitSeconds: JOB_LOCK_WAIT_SECONDS,
    })
    return { summary: { channel: input.channel, ...tree, ...attributes } }
  },
}
