import { PRICE_MAX_KURUS } from "../stock-price"
import { importedVerdict } from "./imported"
import type { ImportedGroup } from "./imported"
import { REMOTE_QUANTITY_MAX } from "./types"

export { foldRows, groupRows } from "./rows"
import type {
  ImportAction,
  ImportDecision,
  ImportReason,
  ItemVariant,
  RemoteProduct,
  RemoteVariant,
  VariantMatch,
} from "./types"

/**
 * The scan's rules (adr/0092 Ek 2026-12-03 §3), pure: a remote variant
 * meets one of ours by its barcode, else by its stock code as our SKU
 * (trimmed, any case). A product whose every variant meets the same
 * product of ours is `link` (listings only, our product unchanged); none
 * met is `create`; anything between, or codes the marketplace repeats or
 * lacks, is `conflict` with a reason the panel explains and the shop
 * resolves. Nothing here links across products without the shop's choice.
 */

/** A code as compared: trimmed, upper case (barcodes are digits; stock codes are any case). */
export const codeKey = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim() ?? ""
  return trimmed === "" ? null : trimmed.toLocaleUpperCase("en-US")
}

/** The spellings a code is looked up under (our database compares exactly). */
export const codeSpellings = (value: string): string[] => {
  const trimmed = value.trim()
  return [...new Set([trimmed, trimmed.toUpperCase(), trimmed.toLowerCase()])].filter(Boolean)
}

/** Our variant as the scan knows it. */
export interface OurVariant {
  variant_id: string
  product_id: string
  barcode: string | null
  sku: string | null
}

/** Ours by code (`codeKey`), and the channel's listings already there. */
export interface OurCatalog {
  byBarcode: ReadonlyMap<string, readonly OurVariant[]>
  bySku: ReadonlyMap<string, readonly OurVariant[]>
  /** Listing key (`codeKey`) → our variant it is linked to on this channel. */
  linkedKeys: ReadonlyMap<string, { variant_id: string; product_id: string }>
  /** Our variants with a listing on this channel (any key). */
  linkedVariants: ReadonlySet<string>
  /** Remote group key (the first 200 characters) → the product an import of this channel made of it. */
  importedGroups?: ReadonlyMap<string, ImportedGroup>
}

export interface Classified {
  decision: ImportDecision
  reason: ImportReason
  action: ImportAction | null
  /** The product `link` goes to. */
  target_product_id: string | null
  variants: ItemVariant[]
}

/** Barcodes (`codeKey`) met on more than one remote variant across the whole catalogue. */
export function repeatedBarcodes(products: readonly RemoteProduct[]): Set<string> {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const product of products) {
    for (const variant of product.variants) {
      const key = codeKey(variant.barcode)
      if (key === null) {
        continue
      }
      if (seen.has(key)) {
        repeated.add(key)
      }
      seen.add(key)
    }
  }
  return repeated
}

const validAmount = (value: number | null) =>
  value === null || (Number.isInteger(value) && value >= 0 && value <= PRICE_MAX_KURUS)

/** Whether a variant's numbers are ones we can keep (kuruş integers, a whole quantity). */
export function validVariant(variant: RemoteVariant): boolean {
  return (
    validAmount(variant.salePrice) &&
    validAmount(variant.listPrice) &&
    Number.isInteger(variant.quantity) &&
    variant.quantity >= 0 &&
    variant.quantity <= REMOTE_QUANTITY_MAX &&
    (variant.vatRate === null || (variant.vatRate >= 0 && variant.vatRate <= 100))
  )
}

const only = (list: readonly OurVariant[] | undefined): OurVariant | "many" | null => {
  if (!list || list.length === 0) {
    return null
  }
  const products = new Set(list.map((each) => each.product_id))
  return products.size > 1 ? "many" : (list[0] ?? null)
}

type VariantOutcome =
  | { kind: "linked"; match: VariantMatch }
  | { kind: "match"; match: VariantMatch }
  | { kind: "none" }
  | { kind: "ambiguous" }
  | { kind: "disagree" }

/** One remote variant against ours: already linked, met, met by two products, codes that disagree, or none. */
export function matchVariant(variant: RemoteVariant, ours: OurCatalog): VariantOutcome {
  const listing = codeKey(variant.listingKey)
  const linked = listing ? ours.linkedKeys.get(listing) : undefined
  if (linked) {
    return { kind: "linked", match: { ...linked, by: "barcode" } }
  }
  const barcode = codeKey(variant.barcode)
  const byBarcode = barcode ? only(ours.byBarcode.get(barcode)) : null
  if (byBarcode === "many") {
    return { kind: "ambiguous" }
  }
  if (byBarcode) {
    return {
      kind: "match",
      match: { variant_id: byBarcode.variant_id, product_id: byBarcode.product_id, by: "barcode" },
    }
  }
  const sku = codeKey(variant.stockCode)
  const bySku = sku ? only(ours.bySku.get(sku)) : null
  if (bySku === "many") {
    return { kind: "ambiguous" }
  }
  if (bySku) {
    // Our SKU carries another barcode: the same code names two goods
    const theirs = codeKey(bySku.barcode)
    if (barcode !== null && theirs !== null && theirs !== barcode) {
      return { kind: "disagree" }
    }
    return {
      kind: "match",
      match: { variant_id: bySku.variant_id, product_id: bySku.product_id, by: "sku" },
    }
  }
  return { kind: "none" }
}

const itemVariant = (
  variant: RemoteVariant,
  match: VariantMatch | null,
  alreadyLinked: boolean
): ItemVariant => ({
  listing_key: variant.listingKey,
  barcode: variant.barcode,
  stock_code: variant.stockCode,
  remote_listing_id: variant.remoteListingId,
  options: variant.options,
  quantity: variant.quantity,
  sale_price: variant.salePrice,
  list_price: variant.listPrice,
  vat_rate: variant.vatRate,
  match,
  already_linked: alreadyLinked,
})

const result = (
  decision: ImportDecision,
  reason: ImportReason,
  variants: ItemVariant[],
  target: string | null = null
): Classified => ({
  decision,
  reason,
  action: decision === "conflict" ? null : decision,
  target_product_id: target,
  variants,
})

/** A remote product's decision, its reason and each variant's match. */
export function classify(
  product: RemoteProduct,
  ours: OurCatalog,
  repeated: ReadonlySet<string>,
  includeArchived: boolean
): Classified {
  const outcomes = product.variants.map((variant) => matchVariant(variant, ours))
  const variants = product.variants.map((variant, index) => {
    const outcome = outcomes[index]
    const match = outcome && "match" in outcome ? outcome.match : null
    return itemVariant(variant, match, outcome?.kind === "linked")
  })
  if (outcomes.every((outcome) => outcome.kind === "linked")) {
    return result("skip", "already_linked", variants)
  }
  // Made by an earlier import; what is not linked has no key to link it by (walk defect 3)
  const keyless = product.variants.map((each) => codeKey(each.listingKey) === null)
  const made = ours.importedGroups?.get(product.groupKey.slice(0, 200))
  if (
    made &&
    keyless.some(Boolean) &&
    outcomes.every((outcome, index) => outcome.kind === "linked" || keyless[index])
  ) {
    // A keyless variant our product does not have was added there since: not hidden (D3)
    const verdict = importedVerdict(
      made,
      product.variants.filter((_, index) => keyless[index])
    )
    return verdict === "already_imported"
      ? result("skip", "already_imported", variants)
      : result("conflict", "partial_match", variants, made.product_id)
  }
  if (product.title.trim() === "" || !product.variants.every(validVariant)) {
    return result("conflict", "invalid_data", variants)
  }
  if (product.variants.some((each) => !codeKey(each.barcode) && !codeKey(each.stockCode))) {
    return result("conflict", "missing_identifiers", variants)
  }
  if (product.variants.some((each) => repeated.has(codeKey(each.barcode) ?? ""))) {
    return result("conflict", "duplicate_barcode", variants)
  }
  if (outcomes.some((outcome) => outcome.kind === "ambiguous")) {
    return result("conflict", "cross_product", variants)
  }
  if (outcomes.some((outcome) => outcome.kind === "disagree")) {
    return result("conflict", "sku_taken", variants)
  }
  const matched = outcomes.flatMap((outcome) =>
    outcome.kind === "match" || outcome.kind === "linked" ? [outcome.match] : []
  )
  if (matched.length === 0) {
    return product.state === "archived" && !includeArchived
      ? result("skip", "remote_archived", variants)
      : result("create", "no_match", variants)
  }
  const products = new Set(matched.map((match) => match.product_id))
  if (products.size > 1) {
    return result("conflict", "cross_product", variants)
  }
  if (matched.length < product.variants.length) {
    return result("conflict", "partial_match", variants, [...products][0] ?? null)
  }
  // A variant of ours listed on the channel under another key: nothing to adopt there
  const fresh = outcomes.filter((outcome) => outcome.kind === "match")
  if (fresh.every((outcome) => ours.linkedVariants.has(outcome.match.variant_id))) {
    return result("skip", "already_linked", variants)
  }
  return result("link", "all_matched", variants, [...products][0] ?? null)
}
