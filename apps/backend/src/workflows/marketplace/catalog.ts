import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import {
  fetchCategoryAttributes,
  fetchCategoryTree,
  trendyolApi,
  trendyolCredentialsOf,
  trendyolFailureOf,
} from "../../lib/marketplaces/trendyol"
import type { TrendyolCredentials } from "../../lib/marketplaces/trendyol"
import type { RemoteAttribute } from "../../lib/marketplaces/types"
import { INTEGRATION_CREDENTIALS_MODULE } from "../../modules/integration-credentials"
import type IntegrationCredentialsModuleService from "../../modules/integration-credentials/service"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import type MarketplaceModuleService from "../../modules/marketplace/service"

type Container = Pick<MedusaContainer, "resolve">

export const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

/** The shop's Trendyol account as stored; refused when none is usable. */
export async function trendyolAccountOf(container: Container): Promise<TrendyolCredentials> {
  const stored = await container
    .resolve<IntegrationCredentialsModuleService>(INTEGRATION_CREDENTIALS_MODULE)
    .read("trendyol")
  const credentials = trendyolCredentialsOf(stored)
  if (!credentials) {
    throw new ValidationError("marketplaces.trendyol_not_connected")
  }
  return credentials
}

/**
 * The category tree read and cached in one go (docs/entegrasyonlar/
 * pazaryeri.md §7 `marketplace-catalog-refresh`). Trendyol is only read:
 * nothing there to undo; the cache is written in one transaction as the
 * step's last act, so a failure leaves it as it was. A failure is kept on
 * the channel (its word, not Trendyol's text) for the panel.
 */
const refreshTreeStep = createStep(
  "marketplace-refresh-trendyol-tree",
  async (_input: undefined, { container }) => {
    const marketplace = marketplaceOf(container)
    const credentials = await trendyolAccountOf(container)
    try {
      const rows = await fetchCategoryTree(trendyolApi(), credentials)
      if (rows.length === 0) {
        // An empty tree is Trendyol's fault, not a reason to drop every category
        throw new ValidationError("marketplaces.catalog_empty")
      }
      const result = await marketplace.replaceCategories("trendyol", rows, new Date())
      return new StepResponse(result)
    } catch (error) {
      const word = error instanceof ValidationError ? "empty" : trendyolFailureOf(error)
      await marketplace.recordCatalogFailure("trendyol", word)
      throw error
    }
  }
)

/**
 * Mapped categories read again in one run at most, and the time they may
 * take together (security review O3): a run stays well inside the
 * background job's ten silent minutes; what is left waits for the next.
 */
export const MAX_MAPPED_PER_RUN = 300
export const MAPPED_BUDGET_MS = 4 * 60 * 1000

/**
 * The mapped categories' attributes read again with the tree (best effort:
 * one that fails keeps its cached list and is counted, the next run tries
 * again; the least recently read go first, so a capped run moves on).
 */
const refreshMappedAttributesStep = createStep(
  "marketplace-refresh-trendyol-mapped-attributes",
  async (_input: undefined, { container }) => {
    const marketplace = marketplaceOf(container)
    const credentials = await trendyolAccountOf(container)
    const deadline = Date.now() + MAPPED_BUDGET_MS
    const ids = await marketplace.mappedRemoteIds("trendyol")
    const cached = await marketplace.categoriesByRemoteId("trendyol", ids)
    const readAt = (id: string) => new Date(cached.get(id)?.attributes_fetched_at ?? 0).getTime()
    // A category Trendyol dropped is not asked about; the oldest list first
    const mapped = ids.filter((id) => cached.has(id)).sort((a, b) => readAt(a) - readAt(b))
    let refreshed = 0
    let failed = 0
    let skipped = 0
    for (const remoteId of mapped) {
      if (refreshed + failed >= MAX_MAPPED_PER_RUN || Date.now() >= deadline) {
        skipped = mapped.length - refreshed - failed
        break
      }
      try {
        const attributes = await fetchCategoryAttributes(trendyolApi(), credentials, remoteId)
        await marketplace.storeAttributes("trendyol", remoteId, attributes, new Date())
        refreshed += 1
      } catch (error) {
        failed += 1
        logger.warn({
          event: "marketplaces.attributes_refresh_failed",
          channel: "trendyol",
          remote_category_id: remoteId,
          err: errorSummary(error),
        })
      }
    }
    return new StepResponse({ refreshed, failed, skipped })
  }
)

export const refreshTrendyolCatalogWorkflow = createWorkflow(
  "marketplace-refresh-trendyol-catalog",
  () => {
    const tree = refreshTreeStep()
    const attributes = refreshMappedAttributesStep()
    return new WorkflowResponse({ tree, attributes })
  }
)

/**
 * One leaf category's attributes read and cached, when it is first picked
 * in the panel. Only a cached leaf is asked about: an id the panel never
 * saw does not become a call to Trendyol.
 */
const cacheAttributesStep = createStep(
  "marketplace-cache-trendyol-attributes",
  async (input: { remote_id: string }, { container }) => {
    const marketplace = marketplaceOf(container)
    const category = (await marketplace.categoriesByRemoteId("trendyol", [input.remote_id])).get(
      input.remote_id
    )
    if (!category) {
      throw new ValidationError("marketplaces.category_unknown", { field: "remote_category_id" })
    }
    if (!category.leaf) {
      throw new ValidationError("marketplaces.category_not_leaf", { field: "remote_category_id" })
    }
    const attributes: RemoteAttribute[] = await fetchCategoryAttributes(
      trendyolApi(),
      await trendyolAccountOf(container),
      input.remote_id
    )
    await marketplace.storeAttributes("trendyol", input.remote_id, attributes, new Date())
    return new StepResponse(attributes)
  }
)

export const cacheTrendyolAttributesWorkflow = createWorkflow(
  "marketplace-cache-trendyol-attributes",
  (input: { remote_id: string }) => new WorkflowResponse(cacheAttributesStep(input))
)
