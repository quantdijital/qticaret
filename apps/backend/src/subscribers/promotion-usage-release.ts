import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { releaseCartCodeUsage } from "../workflows/promotions/usage-claim"

/**
 * A placed order's cart lets go of its codes' limits (`claimCodeUsage`,
 * held from the checkout's `validate` hook): Medusa counted the uses when
 * it placed the order, so the next checkout using one reads them. Medusa
 * sends `order.placed` only for a checkout that finished. A paid card's
 * completion lets go at once (`completePaidCart`); this covers the store's
 * own completion and is the backstop for the rest. Not the loyalty
 * plugin's `orderCreated` hook (one handler per hook). A failure here is
 * logged: the locks expire with Medusa's cart lock in any case.
 */
export default async function promotionUsageRelease({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  try {
    const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order",
      fields: ["id", "cart.id"],
      filters: { id: data.id },
    })
    const cartId = (orders[0] as { cart?: { id?: string | null } | null } | undefined)?.cart?.id
    if (cartId) {
      await releaseCartCodeUsage(container, cartId)
    }
  } catch (error) {
    logger.warn({
      event: "promotions.usage_release_failed",
      order_id: data.id,
      err: errorSummary(error),
    })
  }
}

export const config: SubscriberConfig = { event: "order.placed" }
