import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter, RemoteListingState } from "../../lib/marketplaces/adapter"
import { CONTENT_CLOSABLE_CODES } from "../../lib/marketplaces/issues"
import type { MarketplaceIssue } from "../../lib/marketplaces/issues"
import { PENDING_STATUSES, statusAfterRead, titleDigest } from "../../lib/marketplaces/listing"
import type { ReconcileEvent, RemoteView } from "../../lib/marketplaces/listing"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { variantsByBarcode } from "./listings-data"
import { listingRows, marketplaceOf } from "./listings-context"
import type { ListingRow } from "./listings-context"

type Container = Pick<MedusaContainer, "resolve">

const MARKET = { market: DEFAULT_MARKET }
/** Listings read by key a quarter hour at most; the rest wait for the next run or the night. */
export const PENDING_READ_LIMIT = 100
/** The nightly scan's pages at most (100 a page: twenty thousand listings). */
export const MAX_SCAN_PAGES = 200

export const remoteViewOf = (remote: RemoteListingState | undefined): RemoteView =>
  remote
    ? { status: remote.status, onSale: remote.onSale, found: true }
    : { status: "unknown", onSale: false, found: false }

const TRIGGERS: Record<Exclude<ReconcileEvent, "approved" | null>, IssueInput["trigger"]> = {
  rejected: "listing_rejected",
  needs_document: "listing_needs_document",
  delisted: "listing_delisted",
}

function eventIssue(event: keyof typeof TRIGGERS, remote: RemoteListingState | undefined) {
  const issue: MarketplaceIssue = {
    code: event === "delisted" ? "not_found" : event,
    transient: false,
    // Trendyol's reasons as it gave them, one a line (standard §2: never translated or cut)
    text: remote?.reasons.join("\n") ?? "",
    severity: "error",
  }
  return issue
}

export interface ReconcileSummary {
  read: number
  changed: number
  matched: number
}

/**
 * Stock or price changed on the marketplace by hand (T-P4): ours goes again
 * on the next stock run. Not while a batch of ours is still being applied.
 */
export function stockDrifted(row: ListingRow, remote: RemoteListingState): boolean {
  if (row.stock_batch_ref || row.last_sent_stock === null || row.last_sent_stock === undefined) {
    return false
  }
  const price =
    row.last_sent_price === null || row.last_sent_price === undefined
      ? null
      : Math.round(Number(row.last_sent_price))
  return (
    (remote.stock !== null && remote.stock !== row.last_sent_stock) ||
    (remote.price !== null && price !== null && remote.price !== price)
  )
}

/**
 * Our rows against the marketplace's view of them (pazaryeri.md §7
 * `marketplace-listings-reconcile`): an approval, a rejection with its
 * reasons, a document asked for, a listing taken off sale or gone, a hand
 * edit there (the title: "pazaryerinde farklı"; stock or price: their hash
 * cleared so T-P4 sends ours again). Each change told once (its issue and
 * the grouped bell); an approval closes the listing's issues.
 */
export async function applyRemote(
  container: Container,
  channel: MarketplaceChannelName,
  pairs: { row: ListingRow; remote: RemoteListingState | undefined }[],
  now: Date
): Promise<number> {
  const updates: Record<string, unknown>[] = []
  const issues: IssueInput[] = []
  const approved: string[] = []
  for (const { row, remote } of pairs) {
    const { status, event } = statusAfterRead(row.status, remoteViewOf(remote))
    const differs =
      remote?.title && row.sent_title_digest
        ? titleDigest(remote.title) !== row.sent_title_digest
        : false
    updates.push({
      id: row.id,
      status,
      last_read_at: now,
      ...(remote
        ? {
            on_sale: remote.onSale,
            remote_listing_id: remote.remoteListingId,
            remote_group_id: remote.remoteGroupId,
            remote_differs: differs,
            ...(stockDrifted(row, remote) ? { stock_price_hash: null } : {}),
          }
        : { on_sale: false }),
      ...(event && event !== "approved" ? { issues: [eventIssue(event, remote)] } : {}),
    })
    if (event === "approved") {
      approved.push(row.variant_id)
    } else if (event) {
      issues.push({
        subject_type: "listing",
        subject_id: row.variant_id,
        trigger: TRIGGERS[event],
        issue: eventIssue(event, remote),
      })
    }
  }
  if (updates.length > 0) {
    await marketplaceOf(container).updateMarketplaceListings(updates as never)
  }
  for (const variant of approved) {
    await marketplaceOf(container).resolveIssues(
      channel,
      { subject_type: "listing", subject_id: variant, codes: CONTENT_CLOSABLE_CODES },
      now
    )
  }
  await reportIssues(container, channel, issues, now)
  return updates.filter((update, index) => update["status"] !== pairs[index]?.row.status).length
}

/** The pending listings read by key: a quarter hour's run. */
export async function reconcilePending(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  now: Date = new Date()
): Promise<ReconcileSummary> {
  const read = adapter.readListings?.bind(adapter)
  if (!read) {
    return { read: 0, changed: 0, matched: 0 }
  }
  const rows = (
    await listingRows(container, channel, { status: [...PENDING_STATUSES] }, PENDING_READ_LIMIT * 2)
  )
    // A batch still within its four hours is the poll's; reconcile catches the ones it missed
    .filter((row) => row.remote_key && (row.status === "pending_approval" || !row.submit_ref))
    .slice(0, PENDING_READ_LIMIT)
  if (rows.length === 0) {
    return { read: 0, changed: 0, matched: 0 }
  }
  const page = await call(container, channel, now, () =>
    read(MARKET, { keys: rows.flatMap((row) => row.remote_key ?? []) })
  )
  const byKey = new Map(page.items.map((item) => [item.key, item]))
  const changed = await applyRemote(
    container,
    channel,
    rows.map((row) => ({ row, remote: byKey.get(row.remote_key ?? "") })),
    now
  )
  return { read: rows.length, changed, matched: 0 }
}

/**
 * Every listing on the marketplace, nightly: our rows settled against
 * them (one gone there is `delisted`), and the marketplace's listings we
 * have no row for matched to our variants by barcode (adr/0092; the
 * unmatched ones are left alone, never closed).
 */
export async function reconcileAll(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  now: Date = new Date(),
  /** The job's heartbeat, each page: a long scan is not taken for a dead job. */
  beat: () => Promise<void> = () => Promise.resolve()
): Promise<ReconcileSummary> {
  const read = adapter.readListings?.bind(adapter)
  if (!read) {
    return { read: 0, changed: 0, matched: 0 }
  }
  const remote = new Map<string, RemoteListingState>()
  let cursor: string | undefined
  let complete = false
  for (let pages = 0; pages < MAX_SCAN_PAGES; pages++) {
    const page = await call(container, channel, now, () =>
      read(MARKET, cursor === undefined ? {} : { cursor })
    )
    await beat()
    for (const item of page.items) {
      remote.set(item.key, item)
    }
    cursor = page.cursor
    if (cursor === undefined) {
      complete = true
      break
    }
  }
  const all = (await listingRows(container, channel, {})).filter((row) => row.remote_key)
  const ours = new Set(all.map((row) => row.remote_key))
  // A batch whose result is still readable is the poll's
  const rows = all.filter((row) => !row.submit_ref)
  // A listing missing from a cut scan is not gone: only a whole scan says so
  const pairs = rows
    .filter((row) => complete || remote.has(row.remote_key ?? ""))
    .map((row) => ({ row, remote: remote.get(row.remote_key ?? "") }))
  const changed = await applyRemote(container, channel, pairs, now)
  const matched = await matchExisting(
    container,
    channel,
    [...remote.values()].filter((item) => !ours.has(item.key)),
    now
  )
  return { read: remote.size, changed, matched }
}

/** The marketplace's listings of our barcodes, made our rows with their remote status. */
export async function matchExisting(
  container: Container,
  channel: MarketplaceChannelName,
  remote: readonly RemoteListingState[],
  now: Date
): Promise<number> {
  if (remote.length === 0) {
    return 0
  }
  const variants = await variantsByBarcode(
    container,
    remote.map((item) => item.key)
  )
  if (variants.size === 0) {
    return 0
  }
  const taken = new Set(
    (
      await listingRows(container, channel, {
        variant_id: [...variants.values()].map((v) => v.variant_id),
      })
    ).map((row) => row.variant_id)
  )
  const rows = remote.flatMap((item) => {
    const ours = variants.get(item.key)
    if (!ours || taken.has(ours.variant_id)) {
      return []
    }
    taken.add(ours.variant_id)
    return [
      {
        channel,
        market: DEFAULT_MARKET,
        product_id: ours.product_id,
        variant_id: ours.variant_id,
        remote_key: item.key,
        barcode: item.key,
        remote_listing_id: item.remoteListingId,
        remote_group_id: item.remoteGroupId,
        status: statusAfterRead("pending_approval", remoteViewOf(item)).status,
        on_sale: item.onSale,
        last_read_at: now,
      },
    ]
  })
  if (rows.length > 0) {
    await marketplaceOf(container).createMarketplaceListings(rows)
  }
  return rows.length
}

/** One marketplace call with the shared core's 401/403 streak kept. */
async function call<T>(
  container: Container,
  channel: MarketplaceChannelName,
  now: Date,
  work: () => Promise<T>
): Promise<T> {
  try {
    const result = await work()
    await noteCallWorked(container, channel, now)
    return result
  } catch (error) {
    await noteCallFailed(container, channel, error, now)
    throw error
  }
}

export { call as listingCall }
