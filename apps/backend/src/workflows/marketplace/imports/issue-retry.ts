import type { MedusaContainer } from "@medusajs/framework/types"
import { ValidationError } from "../../../lib/errors"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"
import { retryRun } from "./control"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The Issues tab's "try again" on import items (pazaryeri-standardi.md
 * §3): the failed ones of one run worked again (`retryRun`). An item
 * waiting for the shop's choice is chosen on the import screen, not tried
 * again here.
 */
export async function retryImportItems(
  container: Container,
  channel: MarketplaceChannelName,
  itemIds: readonly string[],
  requestedBy: string | null
): Promise<{ id: string }> {
  const items = await marketplaceOf(container).listMarketplaceImportItems(
    { id: [...itemIds], channel, market: DEFAULT_MARKET },
    { select: ["id", "run_id", "status"], take: null }
  )
  const failed = items.filter((item) => item.status === "failed")
  const runs = new Set(failed.map((item) => item.run_id))
  const [runId] = runs
  if (failed.length === 0 || runs.size !== 1 || !runId) {
    throw new ValidationError("marketplaces.retry_not_supported", { field: "ids" })
  }
  const run = await retryRun(
    container,
    channel,
    runId,
    failed.map((item) => item.id),
    requestedBy
  )
  return { id: run.job_id ?? run.id }
}
