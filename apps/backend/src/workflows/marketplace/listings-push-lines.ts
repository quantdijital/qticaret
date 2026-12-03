import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MarketplaceIssue } from "../../lib/marketplaces/issues"
import type { ProductSnapshot, VariantSnapshot } from "../../lib/marketplaces/listing-build"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { linkedUnlinkedHere } from "./imports/link-mark"
import { loadSnapshots } from "./listings-data"
import { listingRows, marketplaceOf } from "./listings-context"
import type { ListingRow } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

export interface Line {
  product: ProductSnapshot
  variant: VariantSnapshot
  row: ListingRow
}

export interface PushLines {
  lines: Line[]
  /**
   * Variants of a product this channel's import made whose listing there
   * could not be linked (no listing key): never sent as a new listing,
   * which would be a second one of the same product live on the
   * marketplace (PR #690 review O3). Each gets `listing_unlinked`.
   */
  unlinked: { product: ProductSnapshot; variant: VariantSnapshot }[]
}

/** The problem an unlinked variant shows (the panel's own sentence explains it). */
export const LISTING_UNLINKED: MarketplaceIssue = {
  code: "listing_unlinked",
  transient: false,
  text: "",
  field: "barcode",
  severity: "error",
}

/** The products among these that an import of this channel made (`metadata.marketplace_import`). */
async function importedHere(
  container: Container,
  channel: MarketplaceChannelName,
  productIds: readonly string[]
): Promise<Set<string>> {
  if (productIds.length === 0) {
    return new Set()
  }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "metadata"],
    filters: { id: [...productIds] },
  })
  const rows = data as { id: string; metadata?: Record<string, unknown> | null }[]
  return new Set(
    rows
      .filter((row) => {
        const mark = row.metadata?.["marketplace_import"]
        const imported =
          typeof mark === "object" &&
          mark !== null &&
          (mark as Record<string, unknown>)["channel"] === channel
        // A product of ours a link adopted with a keyless variant there counts too (O3, linked)
        return imported || linkedUnlinkedHere(row.metadata, channel)
      })
      .map((row) => row.id)
  )
}

/**
 * The products' variants on the channel, each with its row (`draft` made
 * for one that has none), less the imported products' unlinked variants.
 */
export async function linesOf(
  container: Container,
  channel: MarketplaceChannelName,
  input: { product_ids: string[]; variant_ids?: string[] }
): Promise<PushLines> {
  const products = await loadSnapshots(container, input.product_ids)
  const wanted = input.variant_ids ? new Set(input.variant_ids) : null
  const all = products.flatMap((product) =>
    product.variants
      .filter((variant) => !wanted || wanted.has(variant.id))
      .map((variant) => ({ product, variant }))
  )
  const ids = all.map(({ variant }) => variant.id)
  const known = new Map(
    (await listingRows(container, channel, { variant_id: ids })).map((row) => [row.variant_id, row])
  )
  const imported = await importedHere(
    container,
    channel,
    products.map((product) => product.id)
  )
  const unlinked = all.filter(
    ({ product, variant }) => imported.has(product.id) && !known.get(variant.id)?.remote_key
  )
  const skip = new Set(unlinked.map(({ variant }) => variant.id))
  const variants = all.filter(({ variant }) => !skip.has(variant.id))
  const missing = variants.filter(({ variant }) => !known.has(variant.id))
  if (missing.length > 0) {
    await marketplaceOf(container).createMarketplaceListings(
      missing.map(({ product, variant }) => ({
        channel,
        market: DEFAULT_MARKET,
        product_id: product.id,
        variant_id: variant.id,
        barcode: variant.barcode,
        status: "draft" as const,
      }))
    )
    for (const row of await listingRows(container, channel, {
      variant_id: missing.map(({ variant }) => variant.id),
    })) {
      known.set(row.variant_id, row)
    }
  }
  const lines = variants.flatMap(({ product, variant }) => {
    const row = known.get(variant.id)
    return row ? [{ product, variant, row }] : []
  })
  return { lines, unlinked }
}
