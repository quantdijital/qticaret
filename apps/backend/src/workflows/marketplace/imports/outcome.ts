import { REMOTE_PRODUCT_STATES } from "../../../lib/marketplaces/import/types"
import { listPriceTooHigh } from "../../../lib/marketplaces/kept-prices"
import type {
  ImportError,
  ImportWarning,
  ItemVariant,
  RemoteProductState,
} from "../../../lib/marketplaces/import/types"

/**
 * What working one import item gives: the product it made or linked and
 * what it could not keep, or the reason it failed (a code the panel
 * explains; never the marketplace's or the database's text).
 */

export interface ItemOutcome {
  product_id: string
  warnings: ImportWarning[]
  /** The item's variants again, with what the import learned (`our_quantity`). */
  variants?: ItemVariant[]
}

export class ItemFailure extends Error {
  override readonly name = "ItemFailure"
  readonly code: ImportError
  readonly warnings: ImportWarning[]

  constructor(code: ImportError, warnings: ImportWarning[] = []) {
    super(`marketplace import item failed: ${code}`)
    this.code = code
    this.warnings = warnings
  }
}

/** The remote content the scan kept on the item (cut and checked by the adapter). */
export interface ItemPayload {
  description: string | null
  brand: { id: string | null; name: string } | null
  category: { id: string | null; name: string | null; path: string | null } | null
  attributes: Record<string, string>
  images: string[]
}

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null

/** The stored payload read defensively: a field of the wrong shape is none. */
export function payloadOf(stored: unknown): ItemPayload {
  const raw = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >
  const brand = (raw["brand"] ?? null) as Record<string, unknown> | null
  const category = (raw["category"] ?? null) as Record<string, unknown> | null
  const attributes =
    typeof raw["attributes"] === "object" && raw["attributes"] !== null
      ? Object.entries(raw["attributes"] as Record<string, unknown>)
          .flatMap(([key, value]) => {
            const name = text(key, 100)
            const kept = text(value, 500)
            return name && kept ? [[name, kept] as const] : []
          })
          .slice(0, 50)
      : []
  const brandName = brand ? text(brand["name"], 200) : null
  return {
    // Up to the document's bounds: the converter cuts at a block past them
    description: text(raw["description"], 200_000),
    brand: brandName ? { id: text(brand?.["id"], 100), name: brandName } : null,
    category: category
      ? {
          id: text(category["id"], 100),
          name: text(category["name"], 200),
          path: text(category["path"], 1000),
        }
      : null,
    attributes: Object.fromEntries(attributes),
    images: Array.isArray(raw["images"])
      ? (raw["images"] as unknown[]).flatMap((each) => {
          const url = text(each, 2000)
          return url && /^https?:\/\//i.test(url) ? [url] : []
        })
      : [],
  }
}

/** A kuruş amount kept only when it is one: a non-negative safe integer. */
export const kurus = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null

/**
 * The marketplace's sale price kept on an adopted listing: a whole kuruş
 * amount of 1 or more (a listing's own price is never 0, review O1); none
 * otherwise (the channel's rule prices it).
 */
export const keptSalePrice = (value: number | null | undefined): number | null => {
  const amount = kurus(value)
  return amount !== null && amount >= 1 ? amount : null
}

/**
 * The marketplace's struck-through price on a variant whose sale price is
 * kept, so far above it (over `KEPT_LIST_MAX_RATIO` times) that it is not
 * kept (review D5): the item says so (`list_price_not_kept`).
 */
export const listPriceNotKept = (variant: Pick<ItemVariant, "sale_price" | "list_price">) => {
  const sale = keptSalePrice(variant.sale_price)
  return sale !== null && listPriceTooHigh(sale, kurus(variant.list_price))
}

export const remoteStateOf = (value: string): RemoteProductState =>
  REMOTE_PRODUCT_STATES.find((state) => state === value) ?? "unknown"
