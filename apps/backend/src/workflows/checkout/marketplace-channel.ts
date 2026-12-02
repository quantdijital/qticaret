import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ValidationError } from "../../lib/errors"
import { marketplaceOf } from "../marketplace/listings-context"

/**
 * No cart completes in a marketplace channel's sales channel (security
 * review 2026-12-02): the import places its orders there itself, never
 * through a cart, and that sales channel is what makes an order a
 * marketplace's (`isMarketplaceOrder`). The store route refuses a move
 * into it (`refuseForeignSalesChannel`); this holds for any other way.
 */
export async function refuseMarketplaceChannelCart(
  container: Pick<MedusaContainer, "resolve">,
  cartId: string
): Promise<void> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "sales_channel_id"],
    filters: { id: cartId },
  })
  const salesChannelId = (data[0] as { sales_channel_id?: string | null } | undefined)
    ?.sales_channel_id
  if (!salesChannelId) {
    return
  }
  const rows = await marketplaceOf(container).listMarketplaceChannels(
    { sales_channel_id: salesChannelId },
    { take: 1, select: ["id"] }
  )
  if (rows.length > 0) {
    throw new ValidationError("cart.sales_channel_refused", { field: "sales_channel_id" })
  }
}
