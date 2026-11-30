import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { INTERNATIONAL_MARKET } from "../../lib/international/region"

// Kept apart from sync-region.ts: a reader (the market, the messages' loaders)
// must not load the region workflows, which closes an import cycle.

/** The shop's international region, told by its metadata; null when none was made yet. */
export async function internationalRegion(
  container: MedusaContainer
): Promise<{ id: string; currency_code: string } | null> {
  const regions = await container
    .resolve(Modules.REGION)
    .listRegions({}, { select: ["id", "currency_code", "metadata"], take: null })
  const found = regions.find((region) => region.metadata?.["market"] === INTERNATIONAL_MARKET)
  return found ? { id: found.id, currency_code: found.currency_code } : null
}
