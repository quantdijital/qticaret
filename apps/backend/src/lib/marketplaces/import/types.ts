import { z } from "@medusajs/framework/zod"

/**
 * A marketplace's products brought into our catalogue (adr/0092 Ek
 * 2026-12-03, pazaryeri.md §14): what the adapters read, as one shape for
 * every channel, and the words the scan, the panel and the import share.
 * Amounts are kuruş here; lira only at an adapter's edge.
 */

/** One variant as the marketplace lists it, with its group's fields (one row a variant). */
export interface RemoteProductRow {
  /** The variants' shared key (Trendyol `productMainId`; N11 `productMainId`, else the stock code). */
  groupKey: string
  /** The listing key the channel matches on (`capabilities.listingKey`). */
  listingKey: string | null
  barcode: string | null
  stockCode: string | null
  remoteListingId: string | null
  title: string
  /** HTML as the marketplace keeps it; sanitized where it becomes ours. */
  description: string | null
  brand: { id: string | null; name: string } | null
  category: { id: string | null; name: string | null } | null
  /** The variant's axis values (size, colour…), name → value. */
  options: Record<string, string>
  /** Descriptive attributes (material…), name → value. */
  attributes: Record<string, string>
  images: string[]
  quantity: number
  salePrice: number | null
  listPrice: number | null
  vatRate: number | null
  state: RemoteProductState
  /** The marketplace's desi where it gives one. */
  dimensionalWeight: number | null
}

export const REMOTE_PRODUCT_STATES = [
  "on_sale",
  "off_sale",
  "pending",
  "rejected",
  "archived",
  "locked",
  "unknown",
] as const
export type RemoteProductState = (typeof REMOTE_PRODUCT_STATES)[number]

/** A page of variant rows; `cursor` absent on the last. */
export interface RemoteProductPage {
  rows: RemoteProductRow[]
  cursor?: string
  /** Rows the adapter could not read (a malformed line): counted, never guessed. */
  skipped: number
}

export interface RemoteProductQuery {
  cursor?: string
  size?: number
  /** Archived ones too (Trendyol `archived=true`); default only live ones. */
  archived?: boolean
}

/** A remote product: its variants grouped (`groupKey`). */
export interface RemoteProduct {
  groupKey: string
  title: string
  description: string | null
  brand: { id: string | null; name: string } | null
  category: { id: string | null; name: string | null } | null
  attributes: Record<string, string>
  images: string[]
  state: RemoteProductState
  dimensionalWeight: number | null
  variants: RemoteVariant[]
}

export interface RemoteVariant {
  listingKey: string | null
  barcode: string | null
  stockCode: string | null
  remoteListingId: string | null
  options: Record<string, string>
  quantity: number
  salePrice: number | null
  listPrice: number | null
  vatRate: number | null
  state: RemoteProductState
}

export const IMPORT_RUN_STATUSES = [
  "queued",
  "scanning",
  "ready",
  "importing",
  "done",
  "failed",
  "cancelled",
] as const
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number]

/** A run doing work: at most one a channel. */
export const ACTIVE_RUN_STATUSES: readonly ImportRunStatus[] = ["queued", "scanning", "importing"]

/**
 * A scan older than this is not imported from (PR #690 review O2): its
 * sale and list prices would be fixed on the adopted listings and pushed
 * back to the marketplace. 409 `marketplaces.import_scan_stale`; scan again.
 */
export const IMPORT_SCAN_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Whether a run's scan is too old to import from (no scan time reads as too old). */
export const scanIsStale = (scannedAt: Date | null, now: Date): boolean =>
  scannedAt === null || now.getTime() - scannedAt.getTime() > IMPORT_SCAN_MAX_AGE_MS

export const IMPORT_DECISIONS = ["create", "link", "skip", "conflict"] as const
export type ImportDecision = (typeof IMPORT_DECISIONS)[number]

export const IMPORT_ACTIONS = ["create", "link", "skip"] as const
export type ImportAction = (typeof IMPORT_ACTIONS)[number]

export const IMPORT_ITEM_STATUSES = ["pending", "done", "failed", "skipped"] as const
export type ImportItemStatus = (typeof IMPORT_ITEM_STATUSES)[number]

export const IMPORT_REASONS = [
  "no_match",
  "all_matched",
  "already_linked",
  "remote_archived",
  "partial_match",
  "cross_product",
  "duplicate_barcode",
  "missing_identifiers",
  "sku_taken",
  "invalid_data",
  /**
   * An earlier import made our product of this group; its variants without
   * the channel's listing key (Trendyol barcode, N11 stock code) cannot be
   * linked, the rest are linked already (walk defect 3).
   */
  "already_imported",
] as const
export type ImportReason = (typeof IMPORT_REASONS)[number]

export const IMPORT_ERRORS = [
  "plan_limit",
  "handle_taken",
  "create_failed",
  "link_taken",
  "target_not_found",
  "variant_unmatched",
  "invalid_price",
  "remote_missing",
  "attempts_exhausted",
  "unknown",
] as const
export type ImportError = (typeof IMPORT_ERRORS)[number]

export const IMPORT_WARNINGS = [
  "image_failed",
  "category_created",
  "brand_created",
  "variant_unmatched",
  "price_missing",
  "stock_skipped",
  "description_trimmed",
  "codes_dropped",
  /**
   * Our stock is below the marketplace's on a variant (0 included): the
   * product's listings wait (draft) until the shop chooses which stock
   * stands (`POST …/imports/:id/stock`); the variants keep both numbers.
   */
  "stock_mismatch",
  /** The shop chose (`stock_mismatch` cleared): the listings went live. */
  "stock_resolved",
  /**
   * A variant has no listing key on the marketplace (Trendyol barcode, N11
   * stock code): the product is ours, but no listing of it could be linked
   * (stock, price and orders go by that key there).
   */
  "listing_unlinked",
  /**
   * The marketplace's struck-through price was over ten times its sale
   * price: not kept (PR #690 review D5); the channel's rule and the
   * ten-day cap price the list price.
   */
  "list_price_not_kept",
] as const
export type ImportWarning = (typeof IMPORT_WARNINGS)[number]

export const PRICE_RULES = ["same", "percent", "none"] as const
export type PriceRule = (typeof PRICE_RULES)[number]

export const importOptionsSchema = z
  .object({
    /** Default draft: the shop publishes once it read the products (SEO: duplicate content). */
    publish: z.boolean().default(false),
    import_stock: z.boolean().default(true),
    price_rule: z.enum(PRICE_RULES).default("same"),
    /** With `percent`: −90…200 (−10 is 10 % below the marketplace: no commission here). */
    percent: z.number().min(-90).max(200).nullable().default(null),
    /**
     * The listings adopted keep the marketplace's sale price (a fixed price
     * on the listing) until the shop clears it; off, the channel's price
     * rule on our price goes on the next stock-price sync.
     */
    keep_marketplace_prices: z.boolean().default(true),
  })
  .strict()
export type ImportOptions = z.infer<typeof importOptionsSchema>

/** A variant of ours a remote variant met, and by which code. */
export interface VariantMatch {
  variant_id: string
  product_id: string
  by: "barcode" | "sku"
}

/** A variant as the item keeps it for the panel and the import. */
export interface ItemVariant {
  listing_key: string | null
  barcode: string | null
  stock_code: string | null
  remote_listing_id: string | null
  options: Record<string, string>
  quantity: number
  sale_price: number | null
  list_price: number | null
  vat_rate: number | null
  match: VariantMatch | null
  already_linked: boolean
  /**
   * Our sellable stock in the channel's sales channel when the listing was
   * adopted (0 where the import wrote none); unset before. Compared with
   * `quantity`, the marketplace's (`stock_mismatch`).
   */
  our_quantity?: number | null
}

/** Variant rows a scan reads at most (a bigger catalogue is read in part and says so). */
export const SCAN_MAX_ROWS = 50_000
/** Pages a scan reads at most, whatever their size (a page of 50 rows or more reaches the row cap). */
export const SCAN_MAX_PAGES = Math.ceil(SCAN_MAX_ROWS / 50) + 10
/**
 * The scan's heavy content held at most (descriptions, attributes,
 * picture addresses; characters): past it the scan stops as `truncated`,
 * never the worker's memory (review O3).
 */
export const SCAN_CONTENT_BUDGET = 60_000_000
/** Pictures kept a product (the marketplaces allow 8–12). */
export const GROUP_IMAGES_MAX = 20
/** A variant's marketplace quantity the readers keep (their schemas' bound); one past it is refused. */
export const REMOTE_QUANTITY_MAX = 1_000_000
/** How often the recovery job resumes a silent run before it is `failed` (review O3). */
export const RUN_RECOVERIES_MAX = 3
/** How often an item is tried before it is `attempts_exhausted`. */
export const ITEM_ATTEMPTS_MAX = 3
/** A claimed item older than this is a dead run's: claimed again. */
export const ITEM_CLAIM_STALE_MS = 15 * 60 * 1000
/** A run silent this long (no heartbeat) is resumed by the recovery job. */
export const RUN_STALE_MS = 12 * 60 * 1000
