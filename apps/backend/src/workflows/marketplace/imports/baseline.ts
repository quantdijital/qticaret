import type { MedusaContainer } from "@medusajs/framework/types"
import { contentBaseline } from "../../../lib/marketplaces/content-baseline"
import type { ProductSnapshot } from "../../../lib/marketplaces/listing-build"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"
import { DEFAULT_MARKET } from "../../../lib/marketplaces/types"
import { marketplaceOf } from "../listings-context"
import { loadSnapshots } from "../listings-data"

type Container = Pick<MedusaContainer, "resolve">

/** Our product as a listing reads it now; null when it is gone. */
export async function productSnapshot(
  container: Container,
  productId: string
): Promise<ProductSnapshot | null> {
  const [product] = await loadSnapshots(container, [productId])
  return product ?? null
}

/**
 * The listings the product import adopted start from our product as the
 * import wrote it (walk defect 1, PR #690 review D1). `made` is the
 * product right after the import made it: of the content, only its
 * pictures and description are the import's own later writes. The digest
 * is taken from that, with today's pictures and description; a "değişiklik
 * var" stands when our product now differs from it (an edit of the shop's
 * while the import worked is never hidden), else it is cleared (the
 * import's own events set it).
 */
export async function setContentBaseline(
  container: Container,
  productId: string,
  listingIds: readonly string[],
  made: ProductSnapshot | null = null,
  at: Date = new Date()
): Promise<void> {
  if (listingIds.length === 0) {
    return
  }
  const current = await productSnapshot(container, productId)
  if (!current) {
    return
  }
  const wrote = made
    ? { ...made, images: current.images, description: current.description }
    : current
  const baseline = contentBaseline(wrote)
  const changed = baseline !== contentBaseline(current)
  await marketplaceOf(container).updateMarketplaceListings(
    listingIds.map((id) => ({ id, content_hash: baseline, content_dirty_at: changed ? at : null }))
  )
}

/**
 * An item resumed after the import made its product but stopped before
 * its baseline (review D2): the adopted listings that never got one (no
 * content hash: never sent, never baselined) get it now. A listing
 * baselined or sent before keeps its state (a later run of the same
 * group never hides an edit of the shop's).
 */
export async function resumeContentBaseline(
  container: Container,
  channel: MarketplaceChannelName,
  productId: string
): Promise<void> {
  const rows = await marketplaceOf(container).listMarketplaceListings(
    { channel, market: DEFAULT_MARKET, product_id: productId, content_hash: null },
    { select: ["id"], take: null }
  )
  await setContentBaseline(
    container,
    productId,
    rows.map((row) => row.id)
  )
}
