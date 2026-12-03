import type { MedusaContainer } from "@medusajs/framework/types"
import type { MarketplaceAdapter } from "../../../lib/marketplaces/adapter"
import { classify, foldRows, repeatedBarcodes } from "../../../lib/marketplaces/import/matching"
import {
  SCAN_CONTENT_BUDGET,
  SCAN_MAX_PAGES,
  SCAN_MAX_ROWS,
} from "../../../lib/marketplaces/import/types"
import type { RemoteProduct } from "../../../lib/marketplaces/import/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"
import { listingCall } from "../listings-reconcile"
import { channelListings, ourVariants } from "./ours"
import { readRun, touchRun } from "./runs"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The scan (adr/0092 Ek 2026-12-03 §2): every product of the seller read
 * from the marketplace a page at a time, grouped by its shared code,
 * classified against our catalogue and kept as the run's items. Nothing is
 * written to the catalogue. Run again (a dead job, a cancel), it starts
 * over: the items are written whole at the end, replacing any before.
 */

const MARKET = { market: DEFAULT_MARKET }
const WRITE_CHUNK = 200

/** Lower-case title and codes, for the panel's search. */
const searchOf = (product: RemoteProduct) =>
  [
    product.title,
    product.groupKey,
    ...product.variants.flatMap((each) => [each.barcode ?? "", each.stockCode ?? ""]),
  ]
    .join(" ")
    .toLocaleLowerCase("tr")
    .slice(0, 4000)

async function categoryPaths(
  container: Container,
  channel: MarketplaceChannelName,
  products: readonly RemoteProduct[]
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(products.flatMap((product) => (product.category?.id ? [product.category.id] : []))),
  ]
  if (ids.length === 0) {
    return new Map()
  }
  const rows = await marketplaceOf(container).listMarketplaceCategories(
    { channel, market: DEFAULT_MARKET, remote_id: ids },
    { select: ["remote_id", "path"], take: null }
  )
  return new Map(rows.map((row) => [row.remote_id, row.path]))
}

/**
 * Reads every page, folding each into its groups as it comes (review O3);
 * stops at the row cap, the content budget or the page cap as `truncated`
 * (the rest is a later run's). `cancelled` when the run was stopped.
 */
async function readAll(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  runId: string,
  includeArchived: boolean,
  beat: () => Promise<void>
): Promise<{ products: RemoteProduct[]; cancelled: boolean }> {
  const read = adapter.readRemoteProducts?.bind(adapter)
  if (!read) {
    throw new Error("marketplaces: the channel cannot list its products")
  }
  const groups = new Map<string, RemoteProduct>()
  let cursor: string | undefined
  let pages = 0
  let rows = 0
  let skipped = 0
  let content = 0
  for (;;) {
    const page = await listingCall(container, channel, new Date(), () =>
      read(MARKET, { ...(cursor === undefined ? {} : { cursor }), archived: includeArchived })
    )
    pages += 1
    skipped += page.skipped
    const taken = page.rows.slice(0, Math.max(0, SCAN_MAX_ROWS - rows))
    rows += taken.length
    content += foldRows(groups, taken)
    cursor = page.cursor
    const more = cursor !== undefined || taken.length < page.rows.length
    const truncated =
      more && (rows >= SCAN_MAX_ROWS || content >= SCAN_CONTENT_BUDGET || pages >= SCAN_MAX_PAGES)
    await touchRun(container, runId, {
      scanned_pages: pages,
      scanned_rows: rows,
      skipped_rows: skipped,
      truncated,
    })
    await beat()
    if ((await readRun(container, channel, runId)).cancel_requested) {
      return { products: [...groups.values()], cancelled: true }
    }
    if (cursor === undefined || truncated) {
      return { products: [...groups.values()], cancelled: false }
    }
  }
}

export async function runScan(
  container: Container,
  channel: MarketplaceChannelName,
  adapter: MarketplaceAdapter,
  runId: string,
  beat: () => Promise<void>
): Promise<"ready" | "cancelled"> {
  const run = await readRun(container, channel, runId)
  // Cancelled before the job came to it, or scanned already
  if (run.status !== "queued" && run.status !== "scanning") {
    return run.status === "cancelled" ? "cancelled" : "ready"
  }
  await touchRun(container, runId, { status: "scanning", started_at: new Date(), last_error: null })
  const { products, cancelled } = await readAll(
    container,
    channel,
    adapter,
    runId,
    run.include_archived,
    beat
  )
  if (cancelled) {
    await touchRun(container, runId, { status: "cancelled", finished_at: new Date() })
    return "cancelled"
  }
  const ours = {
    ...(await ourVariants(container, products)),
    ...(await channelListings(container, channel)),
  }
  const repeated = repeatedBarcodes(products)
  const paths = await categoryPaths(container, channel, products)
  const marketplace = marketplaceOf(container)
  // A scan run again replaces what an earlier try of it wrote
  const before = await marketplace.listMarketplaceImportItems(
    { run_id: runId },
    { select: ["id"], take: null }
  )
  if (before.length > 0) {
    await marketplace.deleteMarketplaceImportItems(before.map((row) => row.id))
  }
  const items = products.map((product) => {
    const classified = classify(product, ours, repeated, run.include_archived)
    const path = product.category?.id ? paths.get(product.category.id) : undefined
    return {
      run_id: runId,
      channel,
      market: DEFAULT_MARKET,
      remote_key: product.groupKey,
      title: product.title.slice(0, 500),
      brand: product.brand?.name ?? null,
      category_path: path ?? product.category?.name ?? null,
      image_url: product.images[0] ?? null,
      image_count: product.images.length,
      remote_state: product.state,
      variant_count: product.variants.length,
      payload: {
        description: product.description,
        brand: product.brand,
        category: product.category ? { ...product.category, path: path ?? null } : null,
        attributes: product.attributes,
        images: product.images,
        dimensional_weight: product.dimensionalWeight,
      },
      variants: classified.variants,
      search: searchOf(product),
      decision: classified.decision,
      reason_code: classified.reason,
      action: classified.action,
      target_product_id: classified.target_product_id,
      status: classified.action === "skip" ? ("skipped" as const) : ("pending" as const),
    }
  })
  for (let start = 0; start < items.length; start += WRITE_CHUNK) {
    await marketplace.createMarketplaceImportItems(items.slice(start, start + WRITE_CHUNK) as never)
    await beat()
  }
  // Cancelled while the items were written: the run stays cancelled
  if ((await readRun(container, channel, runId)).cancel_requested) {
    await touchRun(container, runId, { status: "cancelled", finished_at: new Date() })
    return "cancelled"
  }
  await touchRun(container, runId, { status: "ready", scanned_at: new Date() })
  return "ready"
}
