import { containsPattern } from "../security"

/**
 * The stock list's search by a variant's barcode (adr/0094 §8): Medusa's
 * item search reads only the item's own fields (SKU, title), while the
 * barcode, EAN and UPC live on the variant. The variants whose codes hold
 * the search lend their items to the list. Pure, so it is tested on its own.
 */

/** The product variants whose barcode, EAN or UPC holds the search. */
export const variantCodeFilter = (q: string): Record<string, unknown> => {
  const like = { $ilike: containsPattern(q) }
  return { $or: [{ barcode: like }, { ean: like }, { upc: like }] }
}

export interface VariantItems {
  inventory_items?: ({ inventory_item_id?: string | null } | null)[] | null
}

/** The items of the variants found, each once. */
export const itemIdsOf = (variants: readonly VariantItems[]): string[] => [
  ...new Set(
    variants.flatMap((variant) =>
      (variant.inventory_items ?? []).flatMap((link) =>
        link?.inventory_item_id ? [link.inventory_item_id] : []
      )
    )
  ),
]

export interface DatedRow {
  id: string
  created_at?: string | Date | null
}

const timeOf = (row: DatedRow): number => (row.created_at ? new Date(row.created_at).getTime() : 0)

/**
 * The items the item search found and the ones found by a code, each once,
 * newest first (the order the list reads them in), at most `limit`.
 */
export function mergeItemRows<T extends DatedRow>(
  found: readonly T[],
  byCode: readonly T[],
  limit: number
): T[] {
  const seen = new Set(found.map((row) => row.id))
  const extra = byCode.filter((row) => !seen.has(row.id))
  if (extra.length === 0) {
    return found.slice(0, limit)
  }
  return [...found, ...extra].sort((a, b) => timeOf(b) - timeOf(a)).slice(0, limit)
}
