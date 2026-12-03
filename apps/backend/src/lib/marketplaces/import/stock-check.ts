import { codeKey } from "./matching"
import type { ItemVariant } from "./types"

/**
 * The stock rule of an adopted listing (adr/0092 Ek 2026-12-03 §4, PR
 * #683 review C2), pure. A listing the import adopts is live on the
 * marketplace with the seller's stock there; the next stock-price run
 * sends ours. Where ours is below the marketplace's on any variant (0
 * included), the product's listings wait (draft) and the shop chooses:
 * the marketplace's number written to our warehouse, or ours sent as it
 * is. Equal or more: nothing waits. An untracked variant of ours sends no
 * stock, so it never holds.
 */

/** One adopted variant: the marketplace's quantity and our sellable one (null: untracked). */
export interface StockPair {
  remote: number
  ours: number | null
}

/** Whether the product's listings wait for the shop's choice. */
export function heldForStock(pairs: readonly StockPair[]): boolean {
  return pairs.some((pair) => pair.ours !== null && pair.ours < pair.remote)
}

/**
 * The item's variants with our number beside the marketplace's, for the
 * panel (`our_quantity`); a variant not adopted keeps none.
 */
export function withOurQuantities(
  variants: readonly ItemVariant[],
  ours: ReadonlyMap<number, number | null>
): ItemVariant[] {
  return variants.map((variant, index) =>
    ours.has(index) ? { ...variant, our_quantity: ours.get(index) ?? null } : variant
  )
}

export type StockUse = "marketplace" | "ours"
export const STOCK_USES = ["marketplace", "ours"] as const

/** The marketplace's quantity of the item variant a listing key names; null when none does. */
export function remoteQuantityOf(
  variants: readonly ItemVariant[],
  listingKey: string | null
): number | null {
  const key = codeKey(listingKey)
  if (key === null) {
    return null
  }
  const variant = variants.find((each) => codeKey(each.listing_key) === key)
  return variant ? variant.quantity : null
}

/** The item's warnings once the shop chose: the wait gone, the choice said. */
export function resolvedWarnings(warnings: readonly string[]): string[] {
  const kept = warnings.filter((each) => each !== "stock_mismatch" && each !== "stock_resolved")
  return [...kept, "stock_resolved"]
}
