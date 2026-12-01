import type { BatchPoll, ListingPayload, SubmitResult } from "./listing"
import type { ListingRules } from "./listing-build"
import type { RateGroup } from "./rate-limit"
import type {
  CategoryRow,
  MarketplaceChannelName,
  RemoteAttribute,
  RemoteId,
  RemoteValue,
} from "./types"

/**
 * The contract every marketplace's client fulfils (docs/entegrasyonlar/
 * pazaryeri-standardi.md §2, adr/0092 §1). An adapter is a pure client: it
 * keeps no state and writes nothing to the database; the state, the queue,
 * the locks and the retries are the shared workflows'. What a channel can
 * do is its `capabilities`, never an `if` on its name.
 *
 * Frozen in S1 with two adapters (Trendyol, N11's read half). The reads are
 * required; the writes arrive with their PRs (T-P3 listings, T-P5 orders,
 * T-P7 fulfilment, T-P8 claims) and stay optional until both channels have
 * them: the contract suite (`integration-tests/http/marketplace-contract`)
 * skips, and reports, a step a channel does not have yet.
 */

export type ChannelKey = MarketplaceChannelName

/** The marketplace within a channel (`default` for the Turkish ones; Amazon DE, FR…). */
export interface MarketRef {
  market: string
}

export interface Capabilities {
  listing: "own" | "catalog_match" | "both"
  /** Whether a listing waits for the marketplace's approval. */
  listingApproval: boolean
  listingMode: "batch" | "single"
  /** A listing's remote key: Trendyol the barcode, N11 the stock code. */
  listingKey: "barcode" | "stock_code"
  /** Amazon: false (product types). */
  categoryTree: boolean
  /** N11: free text (an attribute's value). */
  brands: "lookup" | "free_text" | "none"
  maxVariantAxes: number | null
  /** Trendyol 20,000: more is cut down, a warning, not an error. */
  maxStock: number | null
  auth: "static_key" | "oauth"
  orderWebhook: "hmac" | "shared_key" | "queue" | "none"
  /** Whether the API lists orders by their last change (else the adapter scans the statuses). */
  orderQueryByUpdate: boolean
  marketplaceLabel: boolean
  ownCarrier: "with_tracking" | "status_only" | "none"
  invoice: "link" | "file" | "none"
  claims: "approve_reject" | "read_only" | "none"
  questions: boolean
  currencies: string[]
  languages: string[]
  sandbox: boolean
}

/** The channel's row and its unsealed secrets: held by one adapter for its life, never passed to a method. */
export interface ResolvedAccount {
  channel: ChannelKey
  market: string
  settings: Record<string, unknown>
  secrets: Record<string, string>
}

export interface AccountCheck {
  status: "valid" | "secret_invalid" | "merchant_invalid"
  /** The webhook's state where the channel has one. */
  webhook?: WebhookState
}

export interface WebhookState {
  id: RemoteId | null
  active: boolean
}

export interface Page<T> {
  items: T[]
  cursor?: string
}

export type ListingKey = string

export type RemoteListingStatus =
  "pending" | "approved" | "rejected" | "needs_document" | "on_sale" | "off_sale" | "unknown"

/** A listing as the marketplace has it now. */
export interface RemoteListingState {
  key: ListingKey
  remoteListingId: RemoteId | null
  remoteGroupId: RemoteId | null
  status: RemoteListingStatus
  onSale: boolean
  stock: number | null
  /** In the marketplace's currency, kuruş. */
  price: number | null
  currency: string
  /** The marketplace's reasons, as it gave them. */
  reasons: string[]
  /** Its title as the marketplace shows it: a hand edit there reads as "pazaryerinde farklı" (T-P3). */
  title?: string | null
}

export interface RemoteOrderLine {
  remoteLineId: RemoteId
  barcode: string | null
  stockCode: string | null
  quantity: number
  /** Kuruş, in the order's currency. */
  unitPrice: number
}

/** An order as the marketplace has it; a webhook's body is only a hint, this is the record. */
export interface RemoteOrder {
  remoteOrderNumber: RemoteId
  remotePackageId: RemoteId | null
  remoteStatus: string
  currency: string
  /** Kuruş, the marketplace's total. */
  total: number
  createdAt: Date
  updatedAt: Date | null
  lines: RemoteOrderLine[]
}

/** Reads: what S1 freezes for every channel. */
export interface MarketplaceReader {
  key: ChannelKey
  capabilities(market: MarketRef): Capabilities
  /** Health, the account and the webhook's state where there is one. */
  checkAccount(): Promise<AccountCheck>
  /** Flat rows: id, parent, name, path, leaf. */
  listCategories(market: MarketRef): Promise<CategoryRow[]>
  categoryAttributes(market: MarketRef, categoryId: RemoteId): Promise<RemoteAttribute[]>
  searchBrands?(market: MarketRef, query: string): Promise<RemoteValue[]>
  /**
   * Approval, rejection and reasons, on sale, stock, price; `keys` is
   * "match the existing listing" (many keys: a paged scan matched here,
   * never a call per key). `beat` is called as it goes: a long read keeps
   * its job alive.
   */
  readListings?(
    market: MarketRef,
    query: {
      keys?: ListingKey[]
      status?: RemoteListingStatus
      cursor?: string
      beat?: () => Promise<void>
    }
  ): Promise<Page<RemoteListingState>>
  /**
   * The orders CHANGED in the window (not only those created in it: an old
   * order's cancel must show). `truncated` when the marketplace's ceiling
   * cut the answer: the job splits the window.
   */
  fetchOrders?(
    market: MarketRef,
    window: { since: Date; until: Date; cursor?: string }
  ): Promise<{ items: RemoteOrder[]; cursor?: string; truncated: boolean }>
  getOrder?(market: MarketRef, remoteOrderNumber: RemoteId): Promise<RemoteOrder | null>
  /** Groups and their calls a minute; the shared Redis bucket spends them. */
  rateLimits: RateGroup[]
}

/**
 * The writes, by intent rather than by a marketplace's own status words;
 * their payload types land with their PRs. Optional until then.
 */
export interface MarketplaceWriter {
  /** What the channel accepts, checked before any call (T-P3 pre-send). */
  listingRules?: ListingRules
  /** One `op` a call (Trendyol's create and update are two endpoints); at most `LISTING_BATCH_SIZE`. */
  pushListings?(market: MarketRef, items: ListingPayload[]): Promise<SubmitResult>
  /** A batch's result while the marketplace keeps it (Trendyol four hours); `done` false while working. */
  pollListings?(market: MarketRef, ref: string): Promise<BatchPoll>
  /** Stock 0 takes a listing off sale; there is no separate pause. */
  pushStockPrice?(market: MarketRef, items: unknown[]): Promise<{ ref: string }>
  acknowledge?(market: MarketRef, pkg: RemoteId): Promise<void>
  markInvoiced?(market: MarketRef, pkg: RemoteId, invoiceNumber: string): Promise<void>
  setTracking?(market: MarketRef, pkg: RemoteId, carrier: string, trackingNo: string): Promise<void>
  cancelLines?(
    market: MarketRef,
    pkg: RemoteId,
    lines: { remoteLineId: RemoteId; qty: number }[],
    reason: string
  ): Promise<void>
}

export type MarketplaceAdapter = MarketplaceReader & MarketplaceWriter
