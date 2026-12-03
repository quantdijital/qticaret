import { createHash } from "node:crypto"
import { stableJson } from "./listing"
import type { ProductSnapshot } from "./listing-build"

/**
 * The content an adopted listing starts from (adr/0092 Ek 2026-12-03,
 * walk defect 1): a listing the product import adopted was never sent by
 * us, its content is what the marketplace had, and the import's own writes
 * (pictures, description) are that content made ours, not an edit. Its
 * `content_hash` holds `base:` and our product's digest as the import left
 * it; an event that leaves the digest unchanged is no change. Once we send
 * the listing, its hash is the sent content's and every edit counts again.
 * Prices, stock and the published state are not content. Pure.
 */

export const BASELINE_PREFIX = "base:"

export const isBaseline = (hash: string | null | undefined): hash is string =>
  typeof hash === "string" && hash.startsWith(BASELINE_PREFIX)

/** Our product's content, digested: what an edit of ours would change. */
export function contentBaseline(product: ProductSnapshot): string {
  const content = {
    title: product.title,
    description: product.description,
    brand: product.brand,
    fields: product.fields,
    categoryIds: [...product.categoryIds].sort(),
    primaryCategoryId: product.primaryCategoryId,
    images: product.images.map((image) => image.id),
    attributes: product.attributes,
    desi: product.desi,
    vatRate: product.vatRate ?? null,
    variants: product.variants
      .map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        barcode: variant.barcode,
        manageInventory: variant.manageInventory,
        options: variant.options,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  }
  return `${BASELINE_PREFIX}${createHash("sha256").update(stableJson(content)).digest("hex")}`
}
