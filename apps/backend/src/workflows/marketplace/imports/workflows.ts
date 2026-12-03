import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { ListingStatus } from "../../../lib/marketplaces/listing"
import type { RemoteProductState } from "../../../lib/marketplaces/import/types"
import { keptPairFor } from "../../../lib/marketplaces/kept-prices"
import type { KeptPrices } from "../../../lib/marketplaces/kept-prices"
import { turkeyDay } from "../../../lib/marketplaces/price-reference"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import type MarketplaceModuleService from "../../../modules/marketplace/service"
import { importProductWorkflow } from "../../catalog/import/import-product"
import type { ImportProductInput } from "../../catalog/import/import-product"

/**
 * The import's writes as workflows (adr/0092 Ek 2026-12-03): a new
 * product made by the catalog import's own workflow, then its listings
 * adopted, in one run, so a failure undoes both (no half product, no
 * listing without its variant); an existing product's listings adopted.
 * Nothing is sent to the marketplace: the listings are its own already.
 */

type Container = Pick<MedusaContainer, "resolve">

/** One listing adopted: the remote variant's keys and state, and our variant (or its place in the new product). */
export interface AdoptedListing {
  /** Ours where known (a link); else the new product's variant at `rank`. */
  variant_id: string | null
  rank: number
  remote_key: string
  barcode: string | null
  remote_listing_id: string | null
  remote_group_id: string
  remote_state: RemoteProductState
  /** Kuruş: the marketplace's sale price kept on the listing (`keep_marketplace_prices`). */
  keep_sale_price: number | null
  /**
   * Kuruş: the marketplace's struck-through price read with it, kept only
   * above the kept sale price (and below ten times it) for
   * `REFERENCE_DAYS` from the adoption (`kept-prices.ts`, review C1).
   */
  keep_list_price?: number | null
  /**
   * Our stock is not the marketplace's (none imported, or below it on a
   * linked product): the listing waits (draft) until the shop chooses
   * (`stock_mismatch`, review C2).
   */
  hold: boolean
}

export interface AdoptInput {
  channel: MarketplaceChannelName
  product_id: string
  listings: AdoptedListing[]
  at: Date
}

/**
 * An adopted listing's own price: the marketplace's sale price as the
 * listing's fixed price (`price_override`, its schema untouched), and the
 * pair with the adoption day in its own column when the struck-through
 * price is above it (`marketplace_prices`, review C1/O1).
 */
export function keptPrices(
  sale: number | null,
  list: number | null | undefined,
  at: Date | string
): { price_override?: { sale_price: number }; marketplace_prices?: KeptPrices } {
  if (sale === null) {
    return {}
  }
  // A step's input crosses the workflow engine as JSON: the date arrives as its ISO string
  const pair = keptPairFor(sale, list, turkeyDay(new Date(at)))
  return pair
    ? { price_override: { sale_price: sale }, marketplace_prices: pair }
    : { price_override: { sale_price: sale } }
}

/** The marketplace's state as our listing status (pazaryeri.md §5's table). */
export function adoptedStatus(state: RemoteProductState, hold: boolean): ListingStatus {
  if (hold) {
    return "draft"
  }
  switch (state) {
    case "pending":
    case "unknown":
      return "pending_approval"
    case "rejected":
      return "rejected"
    case "archived":
      return "paused"
    case "on_sale":
    case "off_sale":
    case "locked":
      return "active"
  }
}

async function variantsByRank(container: Container, productId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "variant_rank"],
    filters: { product_id: productId },
  })
  return new Map(
    (data as { id: string; variant_rank?: number | null }[]).map((row) => [
      row.variant_rank ?? 0,
      row.id,
    ])
  )
}

/** The listings written; undone by removing them (a listing never sent anything). */
export const adoptListingsStep = createStep(
  "marketplace-import-adopt-listings",
  async (input: AdoptInput, { container }) => {
    const ranks = input.listings.some((each) => each.variant_id === null)
      ? await variantsByRank(container, input.product_id)
      : new Map<number, string>()
    const rows = input.listings.flatMap((listing) => {
      const variantId = listing.variant_id ?? ranks.get(listing.rank)
      if (!variantId) {
        return []
      }
      return [
        {
          channel: input.channel,
          market: DEFAULT_MARKET,
          product_id: input.product_id,
          variant_id: variantId,
          remote_key: listing.remote_key,
          barcode: listing.barcode,
          remote_listing_id: listing.remote_listing_id,
          remote_group_id: listing.remote_group_id,
          status: adoptedStatus(listing.remote_state, listing.hold),
          on_sale: listing.remote_state === "on_sale",
          last_read_at: input.at,
          // Live there with the seller's stock: never zeroed before a stock of ours went once
          zero_guard: true,
          ...keptPrices(listing.keep_sale_price, listing.keep_list_price, input.at),
        },
      ]
    })
    if (rows.length === 0) {
      return new StepResponse({ ids: [] as string[] }, [] as string[])
    }
    const made = await container
      .resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
      .createMarketplaceListings(rows)
    const ids = made.map((row) => row.id)
    return new StepResponse({ ids }, ids)
  },
  async (ids, { container }) => {
    if (!ids || ids.length === 0) {
      return
    }
    await container
      .resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
      .deleteMarketplaceListings(ids)
  }
)

export interface CreateImportInput extends ImportProductInput {
  adopt: Omit<AdoptInput, "product_id">
}

/** A new product from the marketplace and its listings adopted, as one. */
export const importMarketplaceProductWorkflow = createWorkflow(
  "marketplace-import-product",
  (input: WorkflowData<CreateImportInput>) => {
    const productId = importProductWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        plan: input.plan,
        location_id: input.location_id,
        ...(input.job_id === undefined ? {} : { job_id: input.job_id }),
        ...(input.actor_id === undefined ? {} : { actor_id: input.actor_id }),
      })),
    })
    const adopted = adoptListingsStep(
      transform({ input, productId }, ({ input, productId }) => ({
        ...input.adopt,
        product_id: productId,
      }))
    )
    return new WorkflowResponse(
      transform({ productId, adopted }, ({ productId, adopted }) => ({
        product_id: productId,
        listing_ids: adopted.ids,
      }))
    )
  }
)

/** An existing product's listings adopted; the product itself unchanged. */
export const linkMarketplaceProductWorkflow = createWorkflow(
  "marketplace-import-link",
  (input: WorkflowData<AdoptInput>) => {
    const adopted = adoptListingsStep(input)
    return new WorkflowResponse(adopted)
  }
)
