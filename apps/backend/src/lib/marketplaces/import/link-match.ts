import { codeKey } from "./matching"
import type { ItemVariant } from "./types"

/**
 * A remote product's variants paired with the variants of the product the
 * shop chose to link it to (adr/0092 Ek 2026-12-03 §3): by barcode, then
 * stock code, then option values; a product of one variant each pairs as
 * it is. A remote variant whose code met another product of ours is never
 * paired here (no link across products without the shop's choice of that
 * product), each of ours at most once, and nothing the channel already
 * lists. Pure.
 */

export interface TargetVariant {
  variant_id: string
  barcode: string | null
  sku: string | null
  options: Record<string, string>
}

export interface LinkPairs {
  /** Remote variant index → our variant. */
  pairs: { index: number; variant_id: string }[]
  /** Remote variants left unlinked: no variant of ours answered. */
  unmatched: number
  /** Remote variants already listed on the channel (theirs or ours). */
  linked: number
}

const optionsKey = (options: Record<string, string>): string | null => {
  const entries = Object.entries(options)
    .map(([name, value]) => [
      name.trim().toLocaleLowerCase("tr"),
      value.trim().toLocaleLowerCase("tr"),
    ])
    .filter(([name, value]) => name !== "" && value !== "")
    .sort(([a = ""], [b = ""]) => a.localeCompare(b))
  return entries.length === 0 ? null : JSON.stringify(entries)
}

/** Keys that name exactly one variant (a key two of ours share pairs nothing). */
function uniqueBy(
  variants: readonly TargetVariant[],
  keyOf: (variant: TargetVariant) => string | null
): Map<string, string> {
  const seen = new Map<string, string | null>()
  for (const variant of variants) {
    const key = keyOf(variant)
    if (key !== null) {
      seen.set(key, seen.has(key) ? null : variant.variant_id)
    }
  }
  return new Map(
    [...seen].flatMap(([key, id]) => (id === null ? [] : [[key, id] as [string, string]]))
  )
}

export function linkPairs(
  remote: readonly ItemVariant[],
  target: { product_id: string; variants: readonly TargetVariant[] },
  taken: { variants: ReadonlySet<string>; keys: ReadonlySet<string> }
): LinkPairs {
  const free = target.variants.filter((variant) => !taken.variants.has(variant.variant_id))
  const byBarcode = uniqueBy(free, (variant) => codeKey(variant.barcode))
  const bySku = uniqueBy(free, (variant) => codeKey(variant.sku))
  const byOptions = uniqueBy(free, (variant) => optionsKey(variant.options))
  const used = new Set<string>()
  const pairs: LinkPairs["pairs"] = []
  let unmatched = 0
  let linked = 0
  const take = (index: number, id: string | undefined): boolean => {
    if (id === undefined || used.has(id)) {
      return false
    }
    used.add(id)
    pairs.push({ index, variant_id: id })
    return true
  }
  for (const [index, variant] of remote.entries()) {
    const key = codeKey(variant.listing_key)
    if (variant.already_linked || (key !== null && taken.keys.has(key))) {
      linked += 1
      continue
    }
    if (key === null || (variant.match && variant.match.product_id !== target.product_id)) {
      unmatched += 1
      continue
    }
    const own =
      variant.match && free.some((each) => each.variant_id === variant.match?.variant_id)
        ? variant.match.variant_id
        : undefined
    const barcode = codeKey(variant.barcode)
    const sku = codeKey(variant.stock_code)
    const options = optionsKey(variant.options)
    const single =
      remote.length === 1 && target.variants.length === 1 ? free[0]?.variant_id : undefined
    const found = [
      own,
      barcode === null ? undefined : byBarcode.get(barcode),
      sku === null ? undefined : bySku.get(sku),
      options === null ? undefined : byOptions.get(options),
      single,
    ].some((id) => take(index, id))
    if (!found) {
      unmatched += 1
    }
  }
  return { pairs, unmatched, linked }
}
