import { z } from "@medusajs/framework/zod"

/**
 * A marketplace buyer's KVKK request (D6; `workflows/legal/erasure/
 * marketplace-buyer.ts`): who is asking, as they gave it. Their phone, or
 * their name with an order number (ours or the marketplace's); the
 * workflow refuses anything that is neither. A POST, so none of it lands
 * in a URL or a log.
 */
export const AdminPostMarketplaceBuyerSearch = z
  .object({
    phone: z.string().max(40).optional(),
    name: z.string().max(200).optional(),
    order_number: z.string().max(64).optional(),
  })
  .strict()
export type AdminPostMarketplaceBuyerSearchType = z.infer<typeof AdminPostMarketplaceBuyerSearch>

/** The orders the search found that the request asks to erase. */
export const AdminPostMarketplaceBuyerErase = z
  .object({
    order_ids: z.array(z.string().min(1).max(64)).min(1).max(20),
  })
  .strict()
export type AdminPostMarketplaceBuyerEraseType = z.infer<typeof AdminPostMarketplaceBuyerErase>
