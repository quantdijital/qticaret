import type { RemoteProductPage, RemoteProductQuery } from "./import/types"
import type { ClaimDecision, ClaimRejectReason, RemoteClaim, SellerCancelReason } from "./claims"
import type { MarketplaceIssue } from "./issues"
import type { BatchPoll, ListingPayload, SubmitResult } from "./listing"
import type { ListingRules } from "./listing-build"
import type { RateGroup } from "./rate-limit"
import type { RemoteQuestion } from "./questions"
import type { RemoteSettlement } from "./settlements"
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
  /** How far back the marketplace lists orders (Trendyol a month, N11 15 days): a longer gap is `import_gap`. */
  orderHistoryDays: number
  marketplaceLabel: boolean
  ownCarrier: "with_tracking" | "status_only" | "none"
  /**
   * Whether the marketplace takes an "invoiced" package status with the
   * invoice's number (Trendyol Invoiced). Absent: it does. N11's REST takes
   * Picking only, so a package there stops after it (`nextPushStep`).
   */
  packageInvoiced?: boolean
  /** The invoice document the marketplace takes: a link, a file, either (`link_file`), or none (T-P7b). */
  invoice: "link" | "file" | "link_file" | "none"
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
  /** Kuruş, in the order's currency: one unit before any discount. */
  unitPrice: number
  /** The line's name as the marketplace sold it. */
  title?: string | null
  /** Kuruş for the whole line: the seller's discount and the marketplace's, kept apart (adr/0092 §2). */
  sellerDiscount?: number
  marketplaceDiscount?: number
  /** Percent, as the marketplace gave it; the amount in kuruş for the whole line. */
  commissionRate?: number | null
  commissionAmount?: number | null
  /** The line's KDV rate where the marketplace gives it. */
  vatRate?: number | null
  /** Cancelled or not supplied: the line no longer ships. */
  cancelled?: boolean
}

/**
 * A package's status in the shared words (pazaryeri.md §5's table); the
 * marketplace's own word stays in `remoteStatus`.
 */
export const PACKAGE_STAGES = [
  "awaiting",
  "created",
  "picking",
  "invoiced",
  "shipped",
  "delivered",
  "undelivered",
  "returned",
  "cancelled",
  "unsupplied",
  "unpacked",
  "unknown",
] as const
export type PackageStage = (typeof PACKAGE_STAGES)[number]

/** A buyer's address, only to deliver and invoice the order (adr/0092 §5); never logged. */
export interface RemoteAddress {
  firstName: string
  lastName: string
  company?: string | null
  line1: string
  line2?: string | null
  city: string
  district?: string | null
  postalCode?: string | null
  /** ISO 3166-1 alpha-2, lower case. */
  countryCode: string
  phone?: string | null
}

/**
 * One package of an order as the marketplace has it (Trendyol and N11 list
 * packages); a webhook's body is only a hint, this is the record. Several
 * packages may share `remoteOrderNumber`: the order is one (adr/0092 §4).
 */
export interface RemoteOrder {
  remoteOrderNumber: RemoteId
  remotePackageId: RemoteId | null
  remoteStatus: string
  stage: PackageStage
  currency: string
  /** Kuruş, the marketplace's total for the package. */
  total: number
  createdAt: Date
  updatedAt: Date | null
  lines: RemoteOrderLine[]
  shippingAddress?: RemoteAddress | null
  billingAddress?: RemoteAddress | null
  buyerKind?: "individual" | "corporate"
  /** When the package must be with the carrier. */
  shipBy?: Date | null
  trackingNumber?: string | null
  /** The marketplace's carrier for the package, as it names it (Trendyol `cargoProviderName`). */
  carrierName?: string | null
}

/** One listing's stock and price as sent (T-P4); money in kuruş, the channel's currency. */
export interface StockPriceItem {
  key: ListingKey
  quantity: number
  salePrice: number
  /** The struck-through price; equal to `salePrice` when there is no discount to show. */
  listPrice: number
  currency: string
}

/** A package in a status call: its id and what still ships of each line. */
export interface PackageRef {
  remotePackageId: RemoteId
  lines: { remoteLineId: RemoteId; quantity: number }[]
}

/** An invoice as a marketplace takes it (T-P7b): its number and date, and a link or the PDF. */
export interface InvoiceDocument {
  number: string
  issuedAt: Date
  url?: string
  pdf?: Uint8Array
}

/** A marketplace's label as it gave it; a thermal printer's text (ZPL) or a PDF. */
export interface LabelResult {
  format: "zpl" | "pdf"
  /** ZPL as text; a PDF as base64. */
  content: string
}

/** A send's outcome: the marketplace's reference, and the lines it refused at once. */
export interface StockPriceResult {
  ref: string | null
  failed: { key: ListingKey; issue: MarketplaceIssue }[]
  /** The same body was sent moments ago (Trendyol: within 15 minutes): a success (`already_sent`). */
  alreadySent?: boolean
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
   * The seller's own products, a page of variant rows at a time, for the
   * import into our catalogue (adr/0092 Ek 2026-12-03); grouped by the
   * shared code (`groupRows`).
   */
  readRemoteProducts?(market: MarketRef, query: RemoteProductQuery): Promise<RemoteProductPage>
  /**
   * The orders CHANGED in the window (not only those created in it: an old
   * order's cancel must show). `truncated` when the marketplace's ceiling
   * cut the answer: the job splits the window. `readUntil` where the
   * adapter cut a too-long window and read it to its last page: the next
   * read starts there (PR #652 review O3).
   */
  fetchOrders?(
    market: MarketRef,
    window: { since: Date; until: Date; cursor?: string }
  ): Promise<{ items: RemoteOrder[]; cursor?: string; truncated: boolean; readUntil?: Date }>
  getOrder?(market: MarketRef, remoteOrderNumber: RemoteId): Promise<RemoteOrder | null>
  /** Every package of the order, latest changed first (a split read whole; review O1). */
  getOrderPackages?(market: MarketRef, remoteOrderNumber: RemoteId): Promise<RemoteOrder[]>
  /** T-P8: claims changed in the window, a page at a time; `truncated` as orders. */
  fetchClaims?(
    market: MarketRef,
    window: { since: Date; until: Date; cursor?: string }
  ): Promise<{ items: RemoteClaim[]; cursor?: string; truncated: boolean; skipped?: number }>
  getClaim?(market: MarketRef, remoteClaimId: RemoteId): Promise<RemoteClaim | null>
  claimRejectReasons?(market: MarketRef): Promise<ClaimRejectReason[]>
  /** One page of the customer questions changed in the window (questions: true). */
  fetchQuestions?(
    market: MarketRef,
    window: { since: Date; until: Date; page: number }
  ): Promise<{ items: RemoteQuestion[]; pages: number; skipped?: number }>
  /** One question by its id, null when the marketplace has none (an answer of unknown outcome). */
  fetchQuestion?(market: MarketRef, remoteId: RemoteId): Promise<RemoteQuestion | null>
  /** The settlement statement of a window, whole or thrown (Trendyol: fifteen days at most). */
  fetchSettlements?(
    market: MarketRef,
    window: { since: Date; until: Date }
  ): Promise<{ rows: RemoteSettlement[]; skipped: number }>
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
  pushStockPrice?(market: MarketRef, items: StockPriceItem[]): Promise<StockPriceResult>
  /** A stock-price batch's per-line result (Trendyol: the batch request, four hours). */
  pollStockPrice?(market: MarketRef, ref: string): Promise<BatchPoll>
  /** Picking: the package is being prepared (T-P7a). */
  acknowledge?(market: MarketRef, pkg: PackageRef): Promise<void>
  /** Invoiced, with the invoice's number (T-P7a; the link is T-P7b's `sendInvoice`). */
  markInvoiced?(market: MarketRef, pkg: PackageRef, invoiceNumber: string): Promise<void>
  /**
   * The invoice itself (T-P7b): a lasting https link to its PDF, or the PDF.
   * One already taken counts as sent (Trendyol answers 409).
   */
  sendInvoice?(market: MarketRef, pkg: PackageRef, invoice: InvoiceDocument): Promise<void>
  /** The shop's own carrier's tracking number; `carrier` is ours, for the record (T-P7a). */
  setTracking?(
    market: MarketRef,
    pkg: PackageRef,
    carrier: string,
    trackingNo: string
  ): Promise<void>
  /** The marketplace's agreed carrier's label for the package, when it gives one (Trendyol ZPL). */
  marketplaceLabel?(
    market: MarketRef,
    pkg: PackageRef,
    trackingNo: string
  ): Promise<LabelResult | null>
  /** An answer to a customer question; the marketplace reviews it before it shows (no edit call). */
  answerQuestion?(market: MarketRef, remoteId: RemoteId, text: string): Promise<void>
  cancelLines?(
    market: MarketRef,
    pkg: RemoteId,
    lines: { remoteLineId: RemoteId; qty: number }[],
    reason: SellerCancelReason
  ): Promise<void>
  /** T-P8: the shop's answer to a claim's waiting items. */
  decideClaim?(market: MarketRef, remoteClaimId: RemoteId, decision: ClaimDecision): Promise<void>
}

export type MarketplaceAdapter = MarketplaceReader & MarketplaceWriter
