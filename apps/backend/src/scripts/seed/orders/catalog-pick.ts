/**
 * Which variants the demo orders buy (pure, unit-tested). The demo
 * catalog's products when enough of them can be ordered; otherwise, only
 * when asked (`own-catalog`), the shop's own published products: orders
 * shipped from them lower real stock and `demo:remove` does not put it
 * back, so the shop's products are never used unasked, and a product sold
 * on a marketplace never (its stock is the channel's too). A variant is
 * only offered when a cart can take it: its product is published and in
 * the store's sales channel, ships with the shipping option the orders
 * use, it has a price in the order currency and stock (or no stock
 * tracking, or backorders allowed).
 */

/** The argument that lets the seed order the shop's own products. */
export const OWN_CATALOG_ARG = "own-catalog"

export interface VariantCandidate {
  handle: string
  variantId: string
  published: boolean
  inSalesChannel: boolean
  hasPrice: boolean
  /** The product ships with the demo shipping option (same profile). */
  shippable: boolean
  giftCard: boolean
  /** Units a cart can take; null when unlimited (not tracked or backorders allowed). */
  available: number | null
  /** The product has a marketplace listing: never ordered from the shop's own catalog. */
  onMarketplace: boolean
}

export interface PickedVariant {
  id: string
  weight: number
  /** Units the orders may use; null when unlimited. */
  stock: number | null
}

/** Fewer orderable demo variants than this, and the shop's own products are used. */
export const MIN_DEMO_VARIANTS = 8
/** The most variants a fallback catalog offers, and per product. */
export const MAX_VARIANTS = 40
const MAX_PER_PRODUCT = 3

export function orderable(candidate: VariantCandidate): boolean {
  return (
    candidate.published &&
    candidate.inSalesChannel &&
    candidate.hasPrice &&
    candidate.shippable &&
    !candidate.giftCard &&
    (candidate.available === null || candidate.available > 0)
  )
}

// A stable hash, so the fallback's best sellers are the same on every run
function hash(text: string): number {
  let value = 2166136261
  for (const char of text) {
    value = Math.imul(value ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0
  }
  return value
}

function byProduct(candidates: VariantCandidate[]): Map<string, VariantCandidate[]> {
  const groups = new Map<string, VariantCandidate[]>()
  for (const candidate of candidates) {
    groups.set(candidate.handle, [...(groups.get(candidate.handle) ?? []), candidate])
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.variantId.localeCompare(b.variantId))
  }
  return groups
}

function spread(variants: VariantCandidate[], weight: number): PickedVariant[] {
  return variants.map((variant) => ({
    id: variant.variantId,
    weight: weight / variants.length,
    stock: variant.available,
  }))
}

export function pickDemoCatalog(
  candidates: VariantCandidate[],
  demo: { handles: string[]; popularity: Record<string, number> },
  { ownCatalog = false }: { ownCatalog?: boolean } = {}
): { source: "demo" | "shop"; variants: PickedVariant[] } {
  const usable = candidates.filter(orderable)
  const handles = new Set(demo.handles)
  const demoVariants = usable.filter((candidate) => handles.has(candidate.handle))
  if (demoVariants.length >= MIN_DEMO_VARIANTS) {
    const variants = [...byProduct(demoVariants)].flatMap(([handle, group]) =>
      spread(group, demo.popularity[handle] ?? 1)
    )
    return { source: "demo", variants }
  }
  if (!ownCatalog) {
    throw new Error(
      `seed: fewer than ${String(MIN_DEMO_VARIANTS)} demo variants can be ordered; run seed:demo, or pass ${OWN_CATALOG_ARG} to order the shop's own products (their stock goes down and demo:remove does not put it back)`
    )
  }
  // The shop's own products, in a fixed shuffled order: the first sell
  // best (weight 3 falling to 0.5), so the best-seller list has a shape
  const own = usable.filter((candidate) => !candidate.onMarketplace)
  const products = [...byProduct(own)].sort(([a], [b]) => hash(a) - hash(b) || a.localeCompare(b))
  const variants: PickedVariant[] = []
  for (const [rank, [, group]] of products.entries()) {
    const room = MAX_VARIANTS - variants.length
    if (room <= 0) {
      break
    }
    const weight = Math.max(0.5, 3 - rank * 0.15)
    variants.push(...spread(group.slice(0, Math.min(MAX_PER_PRODUCT, room)), weight))
  }
  if (variants.length === 0) {
    throw new Error(
      "seed: nothing to order: no published product in the store's sales channel has a TRY price, stock and the demo shipping profile, and no marketplace listing"
    )
  }
  return { source: "shop", variants }
}

/**
 * The lines an order can really take, given what earlier orders used:
 * a line drops to what is left (or out). Updates `left` in place.
 */
export function fitToStock<Line extends { variant: number; quantity: number }>(
  lines: Line[],
  variants: PickedVariant[],
  left: Map<number, number>
): Line[] {
  return lines.flatMap((line) => {
    const stock = variants[line.variant]?.stock
    if (stock === undefined) {
      return []
    }
    if (stock === null) {
      return [line]
    }
    const remaining = left.get(line.variant) ?? stock
    const quantity = Math.min(line.quantity, remaining)
    if (quantity <= 0) {
      return []
    }
    left.set(line.variant, remaining - quantity)
    return [{ ...line, quantity }]
  })
}
