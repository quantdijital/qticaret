import type { Knex } from "@medusajs/framework/mikro-orm/knex"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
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

/**
 * Writes the mark's one key in a single statement (verification DÜŞÜK-2):
 * the product's other metadata, other channels' marks and a seller's edit
 * made meanwhile are not read and written back, so none is lost. A mark
 * already there for the channel is kept.
 */
export async function markLinkUnlinked(
  container: Container,
  productId: string,
  channel: MarketplaceChannelName,
  groupKey: string
): Promise<void> {
  const knex = container.resolve<Knex>(ContainerRegistrationKeys.PG_CONNECTION)
  await knex.raw(
    `UPDATE product
        SET metadata = jsonb_set(
              COALESCE(metadata, '{}'::jsonb),
              ARRAY[?::text],
              jsonb_build_object(?::text, ?::text) || COALESCE(metadata -> ?, '{}'::jsonb)
            )
      WHERE id = ? AND deleted_at IS NULL`,
    [LINK_UNLINKED_MARK, channel, groupKey.slice(0, 200), LINK_UNLINKED_MARK, productId]
  )
}
