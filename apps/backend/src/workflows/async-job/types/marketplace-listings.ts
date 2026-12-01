import { z } from "@medusajs/framework/zod"
import { ValidationError } from "../../../lib/errors"
import { channelFlag } from "../../../lib/marketplaces/channels"
import { marketplaceChannelSchema } from "../../../lib/marketplaces/types"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { CATALOG_ADAPTERS, openAdapter } from "../../marketplace/adapters"
import { assertRunnable } from "../../marketplace/core"
import { underListingsLock } from "../../marketplace/listings-context"
import { pushListings } from "../../marketplace/listings-push"
import { PUSH_LOCK_SECONDS } from "../../marketplace/listings-push-checks"
import { reconcileAll } from "../../marketplace/listings-reconcile"
import type { JobType } from "./types"

/** Products a push names at most: their variants go in batches of 1000. */
export const MAX_PUSH_PRODUCTS = 2000

const id = z.string().trim().min(1).max(100)

export const MarketplaceListingsInput = z
  .object({
    channel: marketplaceChannelSchema,
    /** `push`: send (or match) these products; `match`: read every listing and match by barcode. */
    action: z.enum(["push", "match"]),
    product_ids: z.array(id).max(MAX_PUSH_PRODUCTS).default([]),
    variant_ids: z.array(id).max(10_000).optional(),
    force: z.boolean().default(false),
  })
  .strict()
export type MarketplaceListingsInput = z.infer<typeof MarketplaceListingsInput>

/**
 * A channel's listings sent or matched outside the request (T-P3): queued
 * by the panel's "gönder" and "eşle" and by an issue's "tekrar dene", one
 * at a time, under the channel's listings key. Every marketplace call is
 * in the worker (standard §2). The channel's flag is checked as the job is
 * queued and again as it runs, with its gate (paused, suspended, another
 * instance).
 */
export const marketplaceListings: JobType<MarketplaceListingsInput> = {
  input: MarketplaceListingsInput,
  singleton: true,
  internal: true,
  managersOnly: true,
  resultTtlDays: 7,
  containsPersonalData: false,
  prepare: async (container, input) => {
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (
      !CATALOG_ADAPTERS[input.channel] ||
      !(await settings.isFeatureEnabled(channelFlag(input.channel)))
    ) {
      throw new ValidationError("async_job.type_unknown", { field: "type" })
    }
    if (input.action === "push" && input.product_ids.length === 0) {
      throw new ValidationError("marketplaces.listings_none", { field: "product_ids" })
    }
    return input
  },
  execute: async ({ container, progress }, input) => {
    const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    if (!(await settings.isFeatureEnabled(channelFlag(input.channel)))) {
      throw new ValidationError(`marketplaces.${input.channel}_not_in_plan`)
    }
    await progress(1)
    if (input.action === "match") {
      await assertRunnable(container, input.channel, "listings")
      const adapter = await openAdapter(container, input.channel)
      const summary = await underListingsLock(
        container,
        input.channel,
        () => reconcileAll(container, input.channel, adapter, new Date(), () => progress(50)),
        30,
        PUSH_LOCK_SECONDS
      )
      return { summary: { channel: input.channel, action: input.action, ...summary } }
    }
    const summary = await pushListings(container, input.channel, {
      product_ids: input.product_ids,
      ...(input.variant_ids ? { variant_ids: input.variant_ids } : {}),
      force: input.force,
      progress: (percent) => progress(percent),
    })
    return { summary: { channel: input.channel, action: input.action, ...summary } }
  },
}
