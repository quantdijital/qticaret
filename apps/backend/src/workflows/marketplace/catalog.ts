import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { ValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import type { MarketplaceChannelName, RemoteAttribute } from "../../lib/marketplaces/types"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import type MarketplaceModuleService from "../../modules/marketplace/service"
import { catalogAdapter } from "./adapters"
import { assertRunnable, noteSync } from "./core"

type Container = Pick<MedusaContainer, "resolve">

export const marketplaceOf = (container: Container) =>
  container.resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)

export interface ChannelInput {
  channel: MarketplaceChannelName
}

/**
 * The category tree read and cached in one go (docs/entegrasyonlar/
 * pazaryeri.md §7 `marketplace-catalog-refresh`). The marketplace is only
 * read: nothing there to undo; the cache is written in one transaction as
 * the step's last act, so a failure leaves it as it was. A failure is kept
 * on the channel (its word, not the marketplace's text) for the panel.
 * A catalogue read is not an account check: its 401/403 or its success
 * leaves the account's streak alone (security review D1); only calls that
 * prove the key (`checkAccount`, the seller's own endpoints) move it.
 */
const refreshTreeStep = createStep(
  "marketplace-refresh-tree",
  async (input: ChannelInput, { container }) => {
    const adapter = catalogAdapter(input.channel)
    const marketplace = marketplaceOf(container)
    const session = await adapter.open(container)
    await noteSync(container, input.channel, "catalog", { started: true })
    try {
      const rows = await session.fetchTree()
      if (rows.length === 0) {
        // An empty tree is the marketplace's fault, not a reason to drop every category
        throw new ValidationError("marketplaces.catalog_empty")
      }
      const result = await marketplace.replaceCategories(input.channel, rows, new Date())
      await noteSync(container, input.channel, "catalog", { ok: true })
      return new StepResponse(result)
    } catch (error) {
      const word = error instanceof ValidationError ? "empty" : adapter.failureOf(error)
      await marketplace.recordCatalogFailure(input.channel, word)
      await noteSync(container, input.channel, "catalog", { error: word })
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
  "marketplace-refresh-mapped-attributes",
  async (input: ChannelInput, { container }) => {
    const { channel } = input
    const marketplace = marketplaceOf(container)
    const session = await catalogAdapter(channel).open(container)
    const deadline = Date.now() + MAPPED_BUDGET_MS
    const ids = await marketplace.mappedRemoteIds(channel)
    const cached = await marketplace.categoriesByRemoteId(channel, ids)
    const readAt = (id: string) => new Date(cached.get(id)?.attributes_fetched_at ?? 0).getTime()
    // A category the marketplace dropped is not asked about; the oldest list first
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
        const attributes = await session.fetchAttributes(remoteId)
        await marketplace.storeAttributes(channel, remoteId, attributes, new Date())
        refreshed += 1
      } catch (error) {
        failed += 1
        logger.warn({
          event: "marketplaces.attributes_refresh_failed",
          channel,
          remote_category_id: remoteId,
          err: errorSummary(error),
        })
      }
    }
    return new StepResponse({ refreshed, failed, skipped })
  }
)

export const refreshCatalogWorkflow = createWorkflow(
  "marketplace-refresh-catalog",
  (input: ChannelInput) => {
    const tree = refreshTreeStep(input)
    const attributes = refreshMappedAttributesStep(input)
    return new WorkflowResponse({ tree, attributes })
  }
)

/**
 * One leaf category's attributes read and cached, when it is first picked
 * in the panel. Only a cached leaf is asked about: an id the panel never
 * saw does not become a call to the marketplace. The channel's gate first,
 * as every other run (security review D2).
 */
const cacheAttributesStep = createStep(
  "marketplace-cache-attributes",
  async (input: ChannelInput & { remote_id: string }, { container }) => {
    await assertRunnable(container, input.channel, "catalog")
    const marketplace = marketplaceOf(container)
    const category = (await marketplace.categoriesByRemoteId(input.channel, [input.remote_id])).get(
      input.remote_id
    )
    if (!category) {
      throw new ValidationError("marketplaces.category_unknown", { field: "remote_category_id" })
    }
    if (!category.leaf) {
      throw new ValidationError("marketplaces.category_not_leaf", { field: "remote_category_id" })
    }
    const session = await catalogAdapter(input.channel).open(container)
    const attributes: RemoteAttribute[] = await session.fetchAttributes(input.remote_id)
    await marketplace.storeAttributes(input.channel, input.remote_id, attributes, new Date())
    return new StepResponse(attributes)
  }
)

export const cacheAttributesWorkflow = createWorkflow(
  "marketplace-cache-attributes",
  (input: ChannelInput & { remote_id: string }) => new WorkflowResponse(cacheAttributesStep(input))
)
