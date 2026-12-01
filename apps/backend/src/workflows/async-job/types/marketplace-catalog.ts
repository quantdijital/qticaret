import { z } from "@medusajs/framework/zod"
import { MARKETPLACES_TRENDYOL } from "../../../modules/platform-settings/features"
import { JOB_LOCK_WAIT_SECONDS, runTrendyolCatalogRefresh } from "../../marketplace/refresh"
import type { JobType } from "./types"

export const MarketplaceCatalogInput = z.object({}).strict()
export type MarketplaceCatalogInput = z.infer<typeof MarketplaceCatalogInput>

/**
 * Trendyol's category tree (and the mapped categories' attributes) read
 * outside the request, when the panel's button asks (security review O3):
 * queued by `POST /admin/marketplaces/trendyol/catalog/refresh` only, one
 * at a time, under the same key as the weekly job. The run's failure is
 * kept on the channel for the panel too (`catalog_error`). Its mapped
 * attributes' budget (four minutes) keeps it inside the sweeper's ten.
 */
export const marketplaceCatalog: JobType<MarketplaceCatalogInput> = {
  input: MarketplaceCatalogInput,
  feature: MARKETPLACES_TRENDYOL,
  singleton: true,
  internal: true,
  managersOnly: true,
  resultTtlDays: 7,
  containsPersonalData: false,
  execute: async ({ container, progress }) => {
    await progress(1)
    const { tree, attributes } = await runTrendyolCatalogRefresh(container, {
      waitSeconds: JOB_LOCK_WAIT_SECONDS,
    })
    return { summary: { ...tree, ...attributes } }
  },
}
