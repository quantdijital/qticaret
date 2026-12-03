import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ConflictError, ValidationError, isConflictError } from "../../lib/errors"
import type { ListingStatus } from "../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { enqueueAsyncJobWorkflow } from "../async-job/enqueue-async-job"
import type { MarketplaceListingsInput } from "../async-job/types/marketplace-listings"
import { retryImportItems } from "./imports/issue-retry"
import { marketplaceOf } from "./listings-context"
import { assertNotHeld } from "./listings-push-checks"
import { productEconomics } from "./settlements-reads"

type Container = Pick<MedusaContainer, "resolve">

export const LISTINGS_JOB = "marketplaces.listings"

/** A product's listings on the channel, counted by status, for the Products tab and the badges. */
export interface ProductListingState {
  product_id: string
  statuses: Partial<Record<ListingStatus, number>>
  /** Our content changed since it was sent ("değişiklik var → gönder"). */
  dirty: boolean
  /** The marketplace's title differs from ours ("pazaryerinde farklı"). */
  remote_differs: boolean
  remote_category_override: string | null
  /** The last problem's code, for the badge's hover. */
  last_issue: string | null
  /** Drafts the product import adopted that wait for the shop's stock choice ("Stok kararı bekliyor"). */
  stock_waiting: number
}

interface StateRow {
  product_id: string
  status: ListingStatus
  zero_guard: boolean | null
  content_dirty_at: Date | null
  remote_differs: boolean
  remote_category_override: string | null
  issues: { code?: string }[] | null
}

export async function listingStates(
  container: Container,
  channel: MarketplaceChannelName,
  productIds: readonly string[]
): Promise<ProductListingState[]> {
  if (productIds.length === 0) {
    return []
  }
  const rows = (await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, product_id: [...productIds] },
    {
      select: [
        "product_id",
        "status",
        "content_dirty_at",
        "remote_differs",
        "remote_category_override",
        "issues",
        "zero_guard",
      ],
    }
  )) as unknown as StateRow[]
  const states = new Map<string, ProductListingState>()
  for (const row of rows) {
    const state = states.get(row.product_id) ?? {
      product_id: row.product_id,
      statuses: {},
      dirty: false,
      remote_differs: false,
      remote_category_override: null,
      last_issue: null,
      stock_waiting: 0,
    }
    state.statuses[row.status] = (state.statuses[row.status] ?? 0) + 1
    if (row.status === "draft" && row.zero_guard === true) {
      state.stock_waiting += 1
    }
    state.dirty ||= row.content_dirty_at !== null
    state.remote_differs ||= row.remote_differs
    state.remote_category_override ??= row.remote_category_override
    state.last_issue ??= Array.isArray(row.issues) ? (row.issues[0]?.code ?? null) : null
    states.set(row.product_id, state)
  }
  return [...states.values()]
}

/**
 * Our products for the Products tab (a page, a search by title), each with
 * its listing state on the channel; `listed` keeps those with a row (sent,
 * matched or drafted) or those without one.
 */
export async function listProducts(
  container: Container,
  channel: MarketplaceChannelName,
  query: { q?: string; listed?: boolean; limit: number; offset: number }
) {
  const listedIds =
    query.listed === undefined
      ? null
      : [
          ...new Set(
            (
              await marketplaceOf(container).listMarketplaceListings(
                { channel, market: DEFAULT_MARKET },
                { select: ["product_id"] }
              )
            ).map((row) => row.product_id)
          ),
        ]
  const filters: Record<string, unknown> = {}
  if (query.q) {
    filters["title"] = { $ilike: `%${query.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%` }
  }
  if (listedIds !== null) {
    filters["id"] = query.listed ? listedIds : { $nin: listedIds }
  }
  const { data, metadata } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "title", "thumbnail", "status", "variants.id"],
    filters,
    pagination: { skip: query.offset, take: query.limit, order: { created_at: "DESC" } },
  })
  const products = data as {
    id: string
    title: string
    thumbnail: string | null
    status: string
    variants?: unknown[] | null
  }[]
  const states = new Map(
    (
      await listingStates(
        container,
        channel,
        products.map((product) => product.id)
      )
    ).map((state) => [state.product_id, state])
  )
  const economics = await productEconomics(
    container,
    channel,
    products.map((product) => product.id)
  )
  return {
    products: products.map((product) => ({
      id: product.id,
      title: product.title,
      thumbnail: product.thumbnail,
      status: product.status,
      variant_count: product.variants?.length ?? 0,
      listing: states.get(product.id) ?? null,
      economics: economics.get(product.id) ?? null,
    })),
    count: metadata?.count ?? products.length,
  }
}

/**
 * The channel's listings job queued; one at a time: 409
 * `marketplaces.listings_running`. One product whose listings wait for the
 * import's stock choice: 409 `marketplaces.listing_waits_stock_choice`.
 */
export async function queueListingsJob(
  container: Container,
  input: MarketplaceListingsInput,
  requestedBy: string | null
): Promise<{ id: string }> {
  if (input.action === "push") {
    await assertNotHeld(container, input.channel, input.product_ids, input.variant_ids)
  }
  try {
    const { result } = await enqueueAsyncJobWorkflow(container as MedusaContainer).run({
      input: { type: LISTINGS_JOB, input, requested_by: requestedBy },
    })
    return { id: result.id }
  } catch (error) {
    if (isConflictError(error) && error.safeMessage === "async_job.already_running") {
      throw new ConflictError("marketplaces.listings_running", { cause: error })
    }
    throw error
  }
}

/**
 * The issues' "tekrar dene" (standard §3): listing issues send their
 * variants again (forced: the same content after a fix elsewhere, a
 * mapping, a brand); other subjects are not retried here (their jobs try
 * again on their own); import items are worked again by their run.
 * Unknown or closed ids: 400.
 */
export async function retryIssues(
  container: Container,
  channel: MarketplaceChannelName,
  ids: readonly string[],
  requestedBy: string | null
): Promise<{ id: string }> {
  const issues = await marketplaceOf(container).listMarketplaceIssues(
    { id: [...ids], channel, market: DEFAULT_MARKET, resolved_at: null },
    { select: ["id", "subject_type", "subject_id"] }
  )
  if (issues.length !== new Set(ids).size) {
    throw new ValidationError("marketplaces.issue_unknown", { field: "ids" })
  }
  // A product import's items are worked again by their run (adr/0092 Ek 2026-12-03)
  if (issues.length > 0 && issues.every((issue) => issue.subject_type === "import")) {
    return retryImportItems(
      container,
      channel,
      issues.map((issue) => issue.subject_id),
      requestedBy
    )
  }
  if (issues.some((issue) => issue.subject_type !== "listing")) {
    throw new ValidationError("marketplaces.retry_not_supported", { field: "ids" })
  }
  const variants = [...new Set(issues.map((issue) => issue.subject_id))]
  const rows = await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, variant_id: variants },
    { select: ["product_id", "variant_id"] }
  )
  if (rows.length === 0) {
    throw new ValidationError("marketplaces.issue_unknown", { field: "ids" })
  }
  return queueListingsJob(
    container,
    {
      channel,
      action: "push",
      product_ids: [...new Set(rows.map((row) => row.product_id))],
      variant_ids: rows.map((row) => row.variant_id),
      force: true,
    },
    requestedBy
  )
}
