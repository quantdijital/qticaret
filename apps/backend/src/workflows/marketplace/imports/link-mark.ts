import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { MarketplaceChannelName } from "../../../lib/marketplaces/types"

type Container = Pick<MedusaContainer, "resolve">

/**
 * The mark a link leaves on a product of ours when the marketplace's group
 * has a variant with no listing key (PR #690 review O3, linked products):
 * `metadata.marketplace_link_unlinked[channel] = group key`. The content
 * push then opens no new listing for that product's unlinked variants, as
 * for an imported one (`listings-push-lines.ts`). Its own key, so the
 * import's mark (`marketplace_import`, resume and rescan) keeps its meaning.
 */
export const LINK_UNLINKED_MARK = "marketplace_link_unlinked"

/** True when the product's metadata carries the link mark for this channel. */
export function linkedUnlinkedHere(
  metadata: Record<string, unknown> | null | undefined,
  channel: MarketplaceChannelName
): boolean {
  const mark = metadata?.[LINK_UNLINKED_MARK]
  return (
    typeof mark === "object" &&
    mark !== null &&
    typeof (mark as Record<string, unknown>)[channel] === "string"
  )
}

/** Writes the mark, keeping the product's other metadata (and other channels' marks). */
export async function markLinkUnlinked(
  container: Container,
  productId: string,
  channel: MarketplaceChannelName,
  groupKey: string
): Promise<void> {
  const products = container.resolve(Modules.PRODUCT)
  const [product] = await products.listProducts({ id: [productId] }, { select: ["id", "metadata"] })
  if (!product) {
    return
  }
  const metadata: Record<string, unknown> = product.metadata ?? {}
  if (linkedUnlinkedHere(metadata, channel)) {
    return
  }
  const prior = metadata[LINK_UNLINKED_MARK]
  const marks =
    typeof prior === "object" && prior !== null ? (prior as Record<string, unknown>) : {}
  await products.updateProducts(productId, {
    metadata: {
      ...metadata,
      [LINK_UNLINKED_MARK]: { ...marks, [channel]: groupKey.slice(0, 200) },
    },
  })
}
