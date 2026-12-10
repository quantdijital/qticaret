import { createHash } from "node:crypto"
import type { MarketplaceIssue } from "./issues"
import type { RemoteId } from "./types"

/**
 * A listing's life on a channel (docs/entegrasyonlar/pazaryeri-standardi.md
 * §3 badges, §4 `marketplace_listing`, pazaryeri.md §5): what we send, what
 * the marketplace answers, and the one status each answer leads to. Pure:
 * the workflows read and write the rows, the adapters speak to the
 * marketplace, the decisions are here (T-P3).
 */

export const LISTING_STATUSES = [
  "draft",
  "pending_batch",
  "pending_approval",
  "active",
  "rejected",
  "needs_document",
  "error",
  "paused",
  "delisted",
] as const
export type ListingStatus = (typeof LISTING_STATUSES)[number]

/** A batch is at most this many lines (Trendyol 1000 a request). */
export const LISTING_BATCH_SIZE = 1000
/** How long a batch's result can be read (Trendyol: four hours); later, reconcile reads the listing. */
export const BATCH_RESULT_TTL_MS = 4 * 60 * 60 * 1000

/** One line sent: what a channel's adapter turns into its own body. */
export interface ListingPayload {
  /** Trendyol: a new listing and an update are two calls; one `op` per push. */
  op: "create" | "update"
  /** The remote key (`capabilities.listingKey`): the barcode or the stock code; frozen once sent. */
  key: string
  /** The variants' shared id (Trendyol `productMainId`): our product's id. */
  groupId: string
  stockCode: string
  title: string
  description: string
  brandId: RemoteId | null
  brandName: string | null
  categoryId: RemoteId
  /** Public URLs, in the product's order. */
  images: string[]
  attributes: { id: RemoteId; valueId?: RemoteId; text?: string }[]
  vatRate: number
  /** Desi: volume / 3000, else the weight in kg; one at least. */
  dimensionalWeight: number
  originCountry: string | null
  cargoCompanyId: RemoteId | null
  currency: string
  /** Kuruş. Only a new listing carries them: stock and price are sent by T-P4's job. */
  salePrice?: number
  listPrice?: number
  quantity?: number
}

export interface SubmitResult {
  ref: string
}

/** One line's answer in a batch's result. */
export interface ListingOutcome {
  key: string
  ok: boolean
  issues: MarketplaceIssue[]
}

/** A batch's result: `done` false while the marketplace is still working on it. */
export interface BatchPoll {
  done: boolean
  items: ListingOutcome[]
  /**
   * The whole batch refused (N11 task REJECT) without naming its lines:
   * every line sent in it failed with this issue (PR #652 review O1).
   */
  rejectedAll?: MarketplaceIssue
}

/** A sent line's outcome in a batch's result; undefined when the result does not name it. */
export function outcomeOf(
  named: ReadonlyMap<string, ListingOutcome>,
  poll: Pick<BatchPoll, "rejectedAll">,
  key: string
): ListingOutcome | undefined {
  return (
    named.get(key) ??
    (poll.rejectedAll ? { key, ok: false, issues: [poll.rejectedAll] } : undefined)
  )
}

/** The statuses reconcile reads every quarter hour (the rest nightly). */
export const PENDING_STATUSES: readonly ListingStatus[] = ["pending_batch", "pending_approval"]

/** What a line's batch result makes of the listing. */
export function statusAfterOutcome(
  outcome: ListingOutcome,
  approval: boolean
): { status: ListingStatus; issues: MarketplaceIssue[] } {
  if (outcome.ok) {
    return { status: approval ? "pending_approval" : "active", issues: [] }
  }
  const needsDocument = outcome.issues.some((issue) => issue.code === "needs_document")
  const transient = outcome.issues.length > 0 && outcome.issues.every((issue) => issue.transient)
  return {
    status: needsDocument ? "needs_document" : transient ? "error" : "rejected",
    issues: outcome.issues,
  }
}

/** The marketplace's own view of a listing, as `readListings` gave it. */
export interface RemoteView {
  status:
    "pending" | "approved" | "rejected" | "needs_document" | "on_sale" | "off_sale" | "unknown"
  onSale: boolean
  /** Absent: the listing is not on the marketplace (archived, deleted). */
  found: boolean
}

export type ReconcileEvent = "approved" | "rejected" | "needs_document" | "delisted" | null

/**
 * The status reconcile settles on, and the event to tell (standard §3:
 * a rejection, a document asked for, a listing taken off sale by the
 * marketplace). A listing we paused stays paused; a draft is not ours to
 * move. Missing on the marketplace while we hold it live is `delisted`.
 */
export function statusAfterRead(
  current: ListingStatus,
  remote: RemoteView
): { status: ListingStatus; event: ReconcileEvent } {
  if (current === "draft" || current === "paused") {
    return { status: current, event: null }
  }
  if (!remote.found) {
    const live = current === "active" || current === "pending_approval"
    if (live) {
      return { status: "delisted", event: "delisted" }
    }
    // A batch whose result was never read and whose line never appeared: it did not take
    return { status: current === "pending_batch" ? "error" : current, event: null }
  }
  switch (remote.status) {
    case "rejected":
      return { status: "rejected", event: current === "rejected" ? null : "rejected" }
    case "needs_document":
      return {
        status: "needs_document",
        event: current === "needs_document" ? null : "needs_document",
      }
    case "pending":
      return { status: "pending_approval", event: null }
    case "approved":
    case "on_sale":
    case "off_sale":
      return { status: "active", event: current === "active" ? null : "approved" }
    case "unknown":
      return { status: current, event: null }
  }
}

/** Lines in batches of at most `size`. */
export function batches<T>(items: readonly T[], size: number = LISTING_BATCH_SIZE): T[][] {
  const out: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    out.push(items.slice(start, start + size))
  }
  return out
}

/**
 * The content's hash (§4 `content_hash`): what the shop would call "the
 * listing changed". Images count by their file ids, not their URLs (a CDN
 * or a resize does not send the listing again); stock and price are not
 * content.
 */
export function contentHash(
  payload: Omit<ListingPayload, "op" | "images" | "salePrice" | "listPrice" | "quantity">,
  imageIds: readonly string[]
): string {
  const content = {
    ...payload,
    attributes: [...payload.attributes].sort((a, b) => a.id.localeCompare(b.id)),
    images: imageIds,
  }
  return createHash("sha256").update(stableJson(content)).digest("hex")
}

/** A title's digest: reconcile compares the marketplace's to the one we sent ("pazaryerinde farklı"). */
export const titleDigest = (title: string): string =>
  createHash("sha256").update(title.trim()).digest("hex").slice(0, 32)

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`
  }
  return JSON.stringify(value)
}
