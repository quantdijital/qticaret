import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { importsKeyOf, post, rootOf } from "@/features/marketplaces/import/import-api"
import type {
  ImportItem,
  ImportItemVariant,
  ImportRun,
} from "@/features/marketplaces/import/import-api"

/**
 * Contract change 4: a linked or new listing whose stock on our side is
 * below the marketplace's (0 included), or could not be written, waits
 * (`stock_mismatch`) and nothing is sent until the seller picks which
 * number stands. `marketplace` writes the marketplace's number to the
 * channel's warehouse; `ours` sends ours as it is.
 */

export type StockUse = "marketplace" | "ours"
export const STOCK_MISMATCH = "stock_mismatch"
/** Items the server takes in one choice. */
export const STOCK_BATCH = 200
/** The server's key when the channel has no warehouse to write the marketplace's number to. */
export const NO_LOCATION = "marketplaces.import_no_location"

export interface StockResult {
  updated: number
  items: ImportItem[]
  /** Left as they were: no longer waiting, or a kit whose stock is entered on the product. */
  kept: { id: string; reason: string }[]
}

/** The seller's choice for some items, in batches the server takes; counts and the list are read again after. */
export function useResolveStock(channel: MarketplaceChannel, runId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: { ids: string[]; use: StockUse }): Promise<StockResult> => {
      const total: StockResult = { updated: 0, items: [], kept: [] }
      for (let at = 0; at < input.ids.length; at += STOCK_BATCH) {
        const part = await post<StockResult>(
          `${rootOf(channel)}/${encodeURIComponent(runId)}/stock`,
          { item_ids: input.ids.slice(at, at + STOCK_BATCH), use: input.use }
        )
        total.updated += part.updated
        total.items.push(...part.items)
        total.kept.push(...part.kept)
      }
      return total
    },
    onSettled: () => client.invalidateQueries({ queryKey: importsKeyOf(channel) }),
  })
}

/** Items whose listings wait for the seller's stock choice (0 from an older server). */
export const stockWaitingOf = (run: ImportRun | null | undefined): number =>
  run?.counts.stock_mismatch ?? 0

/** Our number for a variant (none written reads as 0). */
export const ourQuantity = (variant: ImportItemVariant) => variant.our_quantity ?? 0

/** The variants whose numbers differ; all of them when none does (the item waits anyway). */
export function differingVariants(item: Pick<ImportItem, "variants">): ImportItemVariant[] {
  const differing = item.variants.filter((variant) => ourQuantity(variant) !== variant.quantity)
  return differing.length > 0 ? differing : item.variants
}

/** Whether sending ours would put a listing that has stock on the marketplace out of stock. */
export const zeroesListing = (item: Pick<ImportItem, "variants">) =>
  item.variants.some((variant) => ourQuantity(variant) === 0 && variant.quantity > 0)
