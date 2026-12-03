import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import type { MarketplaceAdapter } from "../../lib/marketplaces/adapter"
import type { MarketplaceIssue } from "../../lib/marketplaces/issues"
import { CONTENT_CLOSABLE_CODES, issueOf } from "../../lib/marketplaces/issues"
import { batches, statusAfterRead, titleDigest } from "../../lib/marketplaces/listing"
import type { ListingPayload } from "../../lib/marketplaces/listing"
import { buildListing } from "../../lib/marketplaces/listing-build"
import type { ProductSnapshot, VariantSnapshot } from "../../lib/marketplaces/listing-build"
import { DEFAULT_MARKET } from "../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import type { IssueInput } from "../../modules/marketplace/sql-core"
import { openAdapter } from "./adapters"
import { assertRunnable, noteCallFailed, noteCallWorked } from "./core"
import { reportIssues } from "./issues"
import { loadSnapshots } from "./listings-data"
import { buildContextOf, listingRows, marketplaceOf, underListingsLock } from "./listings-context"
import type { ListingRow } from "./listings-context"
import { remoteViewOf } from "./listings-reconcile"
import {
  assertStillOpen,
  DUPLICATE_BARCODE,
  duplicateKeys,
  heldByImport,
  PUSH_BUDGET_MS,
  PUSH_LOCK_SECONDS,
  remoteByKey,
} from "./listings-push-checks"

type Container = Pick<MedusaContainer, "resolve">

const MARKET = { market: DEFAULT_MARKET }

export interface PushInput {
  product_ids: string[]
  /** Only these variants of the products (a retry); all of them otherwise. */
  variant_ids?: string[]
  /** Send even when the content's hash is what was sent (a retry after a rejection). */
  force?: boolean
  /** The job's progress (0–100) and heartbeat: each batch and each page read calls it. */
  progress?: (percent: number) => Promise<void>
  /** Past it no further batch starts; the rest stay draft for the next push (PUSH_BUDGET_MS). */
  budgetMs?: number
}

export interface PushSummary {
  sent: number
  matched: number
  invalid: number
  unchanged: number
  /** Left for the next push: the budget ran out before their batch. */
  deferred: number
  /** Skipped: adopted by the product import, they wait for the shop's stock choice. */
  held: number
}

interface Writer {
  adapter: MarketplaceAdapter
  push: NonNullable<MarketplaceAdapter["pushListings"]>
  rules: NonNullable<MarketplaceAdapter["listingRules"]>
}

interface Line {
  product: ProductSnapshot
  variant: VariantSnapshot
  row: ListingRow
}

/**
 * Lists the products' variants on the channel (T-P3, pazaryeri.md §6
 * `pushListingsWorkflow`), under the channel's listings key, the channel
 * gate first (paused, suspended, another instance: 409). Each variant gets
 * its row (`draft`) and the pre-send check; what fails it is an issue
 * (`listing_invalid`), nothing is called for it. A new line whose barcode
 * the marketplace already lists is matched, not created again. The rest go
 * in batches of at most 1000, one `op` a batch, and wait as
 * `pending_batch` with the batch's ref. Content unchanged since it was
 * sent is not sent again unless forced. Nothing on the marketplace is
 * undone on failure: a refused call marks its lines `error`.
 */
export async function pushListings(
  container: Container,
  channel: MarketplaceChannelName,
  input: PushInput,
  now: Date = new Date()
): Promise<PushSummary> {
  await assertRunnable(container, channel, "listings")
  const adapter = await openAdapter(container, channel)
  const push = adapter.pushListings?.bind(adapter)
  const rules = adapter.listingRules
  if (!push || !rules) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "marketplaces.not_supported")
  }
  return underListingsLock(
    container,
    channel,
    () => pushLocked(container, channel, { adapter, push, rules }, input, now),
    30,
    PUSH_LOCK_SECONDS
  )
}

async function linesOf(
  container: Container,
  channel: MarketplaceChannelName,
  input: PushInput
): Promise<Line[]> {
  const products = await loadSnapshots(container, input.product_ids)
  const wanted = input.variant_ids ? new Set(input.variant_ids) : null
  const variants = products.flatMap((product) =>
    product.variants
      .filter((variant) => !wanted || wanted.has(variant.id))
      .map((variant) => ({ product, variant }))
  )
  const ids = variants.map(({ variant }) => variant.id)
  const known = new Map(
    (await listingRows(container, channel, { variant_id: ids })).map((row) => [row.variant_id, row])
  )
  const missing = variants.filter(({ variant }) => !known.has(variant.id))
  if (missing.length > 0) {
    await marketplaceOf(container).createMarketplaceListings(
      missing.map(({ product, variant }) => ({
        channel,
        market: DEFAULT_MARKET,
        product_id: product.id,
        variant_id: variant.id,
        barcode: variant.barcode,
        status: "draft" as const,
      }))
    )
    for (const row of await listingRows(container, channel, {
      variant_id: missing.map(({ variant }) => variant.id),
    })) {
      known.set(row.variant_id, row)
    }
  }
  return variants.flatMap(({ product, variant }) => {
    const row = known.get(variant.id)
    return row ? [{ product, variant, row }] : []
  })
}

async function pushLocked(
  container: Container,
  channel: MarketplaceChannelName,
  { adapter, push, rules }: Writer,
  input: PushInput,
  now: Date
): Promise<PushSummary> {
  const marketplace = marketplaceOf(container)
  const lines = await linesOf(container, channel, input)
  const overrides = lines.flatMap(({ row }) => row.remote_category_override ?? [])
  const shared = await buildContextOf(container, channel, overrides)
  const summary: PushSummary = {
    sent: 0,
    matched: 0,
    invalid: 0,
    unchanged: 0,
    deferred: 0,
    held: lines.filter((line) => heldByImport(line.row)).length,
  }
  const invalid: IssueInput[] = []
  const ready: { line: Line; payload: ListingPayload; hash: string }[] = []
  const updates: Record<string, unknown>[] = []
  const started = Date.now()
  const budget = input.budgetMs ?? PUSH_BUDGET_MS
  const progress = input.progress ?? (() => Promise.resolve())
  // A held line waits for the stock choice (review C2): nothing sent, no issue
  const live = lines.filter((line) => line.row.status !== "paused" && !heldByImport(line.row))
  const dupes = await duplicateKeys(
    container,
    channel,
    live.map((line) => ({ variantId: line.variant.id, key: line.variant.barcode }))
  )

  for (const line of live) {
    if (dupes.has(line.variant.id)) {
      const issue = DUPLICATE_BARCODE
      summary.invalid++
      invalid.push(listingIssue(line, "listing_invalid", issue))
      updates.push({ id: line.row.id, issues: [issue], barcode: line.variant.barcode })
      continue
    }
    const op = line.row.remote_key ? "update" : "create"
    const built = buildListing(line.product, line.variant, {
      ...shared,
      rules,
      override: line.row.remote_category_override,
      frozenKey: line.row.remote_key,
      frozenGroupId: line.row.remote_group_id ?? null,
      op,
      now,
    })
    if (!built.ok) {
      summary.invalid++
      invalid.push(...built.issues.map((issue) => listingIssue(line, "listing_invalid", issue)))
      updates.push({ id: line.row.id, issues: built.issues, barcode: line.variant.barcode })
      continue
    }
    if (op === "update" && !input.force && built.hash === line.row.content_hash) {
      summary.unchanged++
      updates.push({ id: line.row.id, content_dirty_at: null })
      continue
    }
    ready.push({ line, payload: built.payload, hash: built.hash })
  }

  // The marketplace's own listing of the barcode first: matched, never created twice
  const creates = ready.filter((item) => item.payload.op === "create")
  const matched = new Set<string>()
  if (creates.length > 0) {
    const byKey = await remoteByKey(
      adapter,
      creates.map((item) => item.payload.key),
      () => progress(5)
    )
    for (const item of creates) {
      const remote = byKey.get(item.payload.key)
      if (!remote) {
        continue
      }
      matched.add(item.line.row.id)
      summary.matched++
      updates.push({
        id: item.line.row.id,
        remote_key: remote.key,
        remote_listing_id: remote.remoteListingId,
        remote_group_id: remote.remoteGroupId,
        status: statusAfterRead("pending_approval", remoteViewOf(remote)).status,
        on_sale: remote.onSale,
        last_read_at: now,
        issues: null,
      })
    }
  }

  // What is known is written before any batch: a later failure loses none of it
  await flush(container, updates)

  const sending = ready.filter((item) => !matched.has(item.line.row.id))
  const chunks = (["create", "update"] as const).flatMap((op) =>
    batches(sending.filter((item) => item.payload.op === op))
  )
  for (const [index, chunk] of chunks.entries()) {
    if (Date.now() - started >= budget) {
      summary.deferred = chunks.slice(index).reduce((sum, rest) => sum + rest.length, 0)
      break
    }
    await assertStillOpen(container, channel)
    try {
      const { ref } = await push(
        MARKET,
        chunk.map((item) => item.payload)
      )
      await noteCallWorked(container, channel, now)
      summary.sent += chunk.length
      for (const item of chunk) {
        updates.push({
          id: item.line.row.id,
          remote_key: item.payload.key,
          barcode: item.payload.key,
          status: "pending_batch",
          submit_ref: ref,
          submitted_at: now,
          content_hash: item.hash,
          content_dirty_at: null,
          sent_title_digest: titleDigest(item.payload.title),
          remote_differs: false,
          issues: null,
        })
      }
    } catch (error) {
      await noteCallFailed(container, channel, error, now)
      const issue = issueOf(error)
      if (issue.transient) {
        await flush(container, updates)
        throw error
      }
      for (const item of chunk) {
        invalid.push(listingIssue(item.line, "listing_rejected", issue))
        updates.push({ id: item.line.row.id, status: "error", issues: [issue] })
      }
    }
    // Each batch's ref is written as it is had: a push cut short never sends it again
    await flush(container, updates)
    await progress(5 + Math.floor((90 * (index + 1)) / chunks.length))
  }
  await flush(container, updates)
  const cleared = lines.filter(
    (line) => !heldByImport(line.row) && !invalid.some((i) => i.subject_id === line.variant.id)
  )
  for (const [at, line] of cleared.entries()) {
    if (at % 200 === 199) {
      await progress(96)
    }
    await marketplace.resolveIssues(
      channel,
      { subject_type: "listing", subject_id: line.variant.id, codes: CONTENT_CLOSABLE_CODES },
      now
    )
  }
  await reportIssues(container, channel, invalid, now)
  return summary
}

export function listingIssue(
  line: Pick<Line, "variant">,
  trigger: IssueInput["trigger"],
  issue: MarketplaceIssue
): IssueInput {
  return { subject_type: "listing", subject_id: line.variant.id, trigger, issue }
}

async function flush(container: Container, updates: Record<string, unknown>[]): Promise<void> {
  if (updates.length > 0) {
    await marketplaceOf(container).updateMarketplaceListings(updates as never)
    updates.length = 0
  }
}
