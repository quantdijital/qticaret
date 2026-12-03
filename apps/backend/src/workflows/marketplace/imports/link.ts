import type { MedusaContainer } from "@medusajs/framework/types"
import { uniqueViolationKeys } from "../../../lib/errors"
import { errorSummary, logger } from "../../../lib/logging"
import { codeKey, codeSpellings } from "../../../lib/marketplaces/import/matching"
import { linkPairs } from "../../../lib/marketplaces/import/link-match"
import { heldForStock, withOurQuantities } from "../../../lib/marketplaces/import/stock-check"
import type { ImportWarning } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"
import type { WorkContext } from "./create"
import { ItemFailure, keptSalePrice, kurus, listPriceNotKept, remoteStateOf } from "./outcome"
import type { ItemOutcome } from "./outcome"
import { markLinkUnlinked } from "./link-mark"
import { productVariants } from "./ours"
import type { ItemRow } from "./runs"
import { itemVariants } from "./runs"
import { ourStock } from "./stock-ours"
import { linkMarketplaceProductWorkflow } from "./workflows"

/**
 * A remote product's listings adopted onto a product of ours (adr/0092 Ek
 * 2026-12-03 §3): the product the scan met by every code, or the one the
 * shop chose. Our product is not changed; only the listing rows are
 * written, keyed as the marketplace keys them. A remote variant no variant
 * of ours answers is left unlinked and named (`variant_unmatched`).
 */

/** What the channel lists already of these variants and keys. */
async function takenOnChannel(
  work: WorkContext,
  variantIds: readonly string[],
  keys: readonly string[]
) {
  const marketplace = marketplaceOf(work.container)
  const filters = { channel: work.channel, market: DEFAULT_MARKET }
  const [byVariant, byKey] = await Promise.all([
    variantIds.length
      ? marketplace.listMarketplaceListings(
          { ...filters, variant_id: [...variantIds] },
          { select: ["variant_id"], take: null }
        )
      : [],
    keys.length
      ? marketplace.listMarketplaceListings(
          { ...filters, remote_key: [...keys] },
          { select: ["remote_key"], take: null }
        )
      : [],
  ])
  return {
    variants: new Set(byVariant.map((row) => row.variant_id)),
    keys: new Set(byKey.flatMap((row) => codeKey(row.remote_key) ?? [])),
  }
}

export async function linkFromItem(work: WorkContext, item: ItemRow): Promise<ItemOutcome> {
  const targetId = item.target_product_id
  if (!targetId) {
    throw new ItemFailure("target_not_found")
  }
  const ours = await productVariants(work.container, targetId)
  if (ours.length === 0) {
    throw new ItemFailure("target_not_found")
  }
  const variants = itemVariants(item.variants)
  const keys = [
    ...new Set(
      variants.flatMap((variant) => (variant.listing_key ? codeSpellings(variant.listing_key) : []))
    ),
  ]
  const taken = await takenOnChannel(
    work,
    ours.map((each) => each.variant_id),
    keys
  )
  const { pairs, unmatched } = linkPairs(variants, { product_id: targetId, variants: ours }, taken)
  // A variant with no listing key there is never paired: said apart from one we did not find
  const keyless = variants.filter(
    (variant) => !variant.already_linked && codeKey(variant.listing_key) === null
  ).length
  const warnings: ImportWarning[] = [
    ...(unmatched > keyless ? ["variant_unmatched" as const] : []),
    ...(keyless > 0 ? ["listing_unlinked" as const] : []),
  ]
  if (pairs.length === 0 && !(keyless > 0 && unmatched === keyless)) {
    throw new ItemFailure("variant_unmatched")
  }
  // A keyless variant there: the content push opens no new listing for this product's
  // unlinked variants (O3, linked). Marked first, so a failed mark links nothing.
  if (keyless > 0) {
    await markLinkUnlinked(work.container, targetId, work.channel, item.remote_key)
  }
  if (pairs.length === 0) {
    // Nothing to adopt, nothing failed: the item is our product already (walk defect 3)
    return { product_id: targetId, warnings }
  }
  // Ours below the marketplace's on any variant (0 included): the listings wait (review C2)
  const stock = await ourStock(
    work.container,
    work.channel,
    pairs.map((pair) => pair.variant_id)
  )
  const quantities = new Map(
    pairs.map(({ index, variant_id }) => [index, stock.get(variant_id) ?? null])
  )
  const hold = heldForStock(
    pairs.map(({ index }) => ({
      remote: variants[index]?.quantity ?? 0,
      ours: quantities.get(index) ?? null,
    }))
  )
  if (hold) {
    warnings.push("stock_mismatch")
  }
  if (
    work.options.keep_marketplace_prices &&
    pairs.some(({ index }) => {
      const variant = variants[index]
      return variant !== undefined && listPriceNotKept(variant)
    })
  ) {
    warnings.push("list_price_not_kept")
  }
  try {
    await linkMarketplaceProductWorkflow(work.container as MedusaContainer).run({
      input: {
        channel: work.channel,
        product_id: targetId,
        at: work.at,
        listings: pairs.flatMap(({ index, variant_id }) => {
          const variant = variants[index]
          if (!variant?.listing_key) {
            return []
          }
          return [
            {
              variant_id,
              rank: index,
              remote_key: variant.listing_key,
              barcode: variant.barcode,
              remote_listing_id: variant.remote_listing_id,
              remote_group_id: item.remote_key,
              remote_state: remoteStateOf(item.remote_state),
              keep_sale_price: work.options.keep_marketplace_prices
                ? keptSalePrice(variant.sale_price)
                : null,
              keep_list_price: kurus(variant.list_price),
              hold,
            },
          ]
        }),
      },
    })
  } catch (error) {
    // Linked meanwhile (another run, the listings' own match): the key is someone else's now
    if (uniqueViolationKeys(error) !== null) {
      throw new ItemFailure("link_taken", warnings)
    }
    logger.warn({
      event: "marketplaces.import_link_failed",
      channel: work.channel,
      item: item.id,
      err: errorSummary(error),
    })
    throw new ItemFailure("unknown", warnings)
  }
  return { product_id: targetId, warnings, variants: withOurQuantities(variants, quantities) }
}
